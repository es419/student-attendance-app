const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const C = require('../calc.js');
const source = fs.readFileSync(require.resolve('../app.js'), 'utf8');
const quiet = { error() {} };
function section(start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `Missing source section: ${start}`);
  return source.slice(a, b);
}
const clone = v => JSON.parse(JSON.stringify(v));
const mk = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const original = { type: 'work', in: '08:00', out: '12:00', brk: 0 };

// Runs the real mutateMonth + onAddEntry against an in-memory kv store.
function editor({ daysByMonth = {}, originalDate, snapshot, form }) {
  const db = {};
  for (const [month, days] of Object.entries(daysByMonth)) {
    db[`attendance:${month}`] = { days: clone(days) };
  }
  const messages = [];
  const fields = {
    '#entryDate': form.date, '#entryType': form.type || 'work',
    '#entryIn': form.in || '08:00', '#entryOut': form.out || '12:00',
    '#entryBreak': form.brk ?? 0, '#entryNote': form.note || ''
  };
  const c = vm.createContext({
    currentUserId: 'owner', currentDate: new Date(2026, 10, 26),
    entrySaving: false, entryOriginalDate: originalDate,
    entryEntrySnapshot: clone(snapshot ?? null), entryTagValue: '',
    editorResolvesSession: false, activeSession: null,
    settings: { sickDayHours: 8 }, AttendanceCalc: C,
    AttendanceRecords: require('../records.js'), deepClone: clone,
    monthKey: mk, loadMonth: async () => {}, render() {},
    showToast: m => messages.push(m), checkCapWarning() {},
    closeActiveSession: async () => {}, writeInitialCache() {},
    console: quiet,
    document: { querySelector: () => null },
    $: sel => ({ value: fields[sel] }),
    kvGetStrict: async key => clone(db[key] || null),
    kvSet: async (key, value) => { db[key] = clone(value); return true; }
  });
  vm.runInContext(section('async function mutateMonth(', '// ---- active shift'), c);
  vm.runInContext(section('async function onAddEntry(', 'async function savePayslipComparison('), c);
  const submit = () => c.onAddEntry({ preventDefault() {}, submitter: null });
  return { c, db, messages, submit };
}

test('editing an entry to a new date in the same month moves it, not duplicates it', async () => {
  const h = editor({
    daysByMonth: { '2026-11': { '2026-11-25': original } },
    originalDate: '2026-11-25', snapshot: original,
    form: { date: '2026-11-26' }
  });
  await h.submit();
  const days = h.db['attendance:2026-11'].days;
  assert.equal(days['2026-11-25'], undefined);
  assert.deepEqual(days['2026-11-26'], original);
  assert.match(h.messages.at(-1), /היום נשמר/);
});

test('editing an entry into another month removes it from the old month', async () => {
  const h = editor({
    daysByMonth: { '2026-11': { '2026-11-30': original }, '2026-12': {} },
    originalDate: '2026-11-30', snapshot: original,
    form: { date: '2026-12-01' }
  });
  await h.submit();
  assert.equal(h.db['attendance:2026-11'].days['2026-11-30'], undefined);
  assert.deepEqual(h.db['attendance:2026-12'].days['2026-12-01'], original);
});

test('moving onto a date that already has an entry keeps both records', async () => {
  const other = { type: 'work', in: '09:00', out: '13:00', brk: 0 };
  const h = editor({
    daysByMonth: { '2026-11': { '2026-11-25': original, '2026-11-26': other } },
    originalDate: '2026-11-25', snapshot: original,
    form: { date: '2026-11-26' }
  });
  await h.submit();
  const days = h.db['attendance:2026-11'].days;
  assert.deepEqual(days['2026-11-25'], original);
  assert.deepEqual(days['2026-11-26'], other);
  assert.match(h.messages.at(-1), /כבר קיים רישום/);
});

test('moving an entry that changed on another device is refused', async () => {
  const changed = { type: 'work', in: '07:00', out: '12:00', brk: 0 };
  const h = editor({
    daysByMonth: { '2026-11': { '2026-11-25': changed } },
    originalDate: '2026-11-25', snapshot: original,
    form: { date: '2026-11-26' }
  });
  await h.submit();
  const days = h.db['attendance:2026-11'].days;
  assert.deepEqual(days['2026-11-25'], changed);
  assert.equal(days['2026-11-26'], undefined);
  assert.match(h.messages.at(-1), /השתנה במכשיר אחר/);
});

test('saving a brand-new entry on a changed date deletes nothing', async () => {
  const other = { type: 'sick' };
  const h = editor({
    daysByMonth: { '2026-11': { '2026-11-25': other } },
    originalDate: '2026-11-25', snapshot: null,
    form: { date: '2026-11-26' }
  });
  await h.submit();
  const days = h.db['attendance:2026-11'].days;
  assert.deepEqual(days['2026-11-25'], other);
  assert.deepEqual(days['2026-11-26'], original);
});
