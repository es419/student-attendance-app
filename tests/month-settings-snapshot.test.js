// Per-month settings snapshot (stage 7): a month record created from now on
// freezes the pay-relevant settings it started with (`settingsSnapshot`), so
// changing the hourly rate / deduction percents later does not rewrite
// historical months. Months created before snapshots existed have no snapshot
// and keep falling back to the current settings everywhere.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const C = require('../calc.js');
const source = fs.readFileSync(require.resolve('../app.js'), 'utf8');
const clone = v => JSON.parse(JSON.stringify(v));
const quiet = { error() {} };

function section(start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `Missing source section: ${start}`);
  return source.slice(a, b);
}

const oldSettings = {
  hourlyRate: 40, regularHours: 8, sickDayHours: 8, ot125Hours: 2, monthlyCap: 120,
  freeBreakMinutes: 40,
  deductions: [{ id: 'p', name: 'פנסיה', percent: 10 }],
  additions: [{ id: 't', name: 'נסיעות', amount: 200 }]
};
// Same shape, every pay figure changed, plus non-pay fields that must not freeze.
const newSettings = {
  hourlyRate: 50, regularHours: 7, sickDayHours: 4, ot125Hours: 1, monthlyCap: 100,
  freeBreakMinutes: 0,
  deductions: [{ id: 'p', name: 'פנסיה', percent: 20 }],
  additions: [{ id: 't', name: 'נסיעות', amount: 300 }],
  themeMode: 'dark', accentColor: 'teal', hoursFormat: 'clock', capWarnHours: 5,
  workPlan: { weeklyHours: 20 }
};
const oneDay = { '2026-09-01': { type: 'work', in: '08:00', out: '16:00', brk: 0 } };

test('settingsSnapshot keeps only the pay-relevant fields, as a copy', () => {
  const snapshot = C.settingsSnapshot(newSettings);
  assert.deepEqual(Object.keys(snapshot).sort(), [...C.SETTINGS_SNAPSHOT_FIELDS].sort());
  assert.equal(snapshot.hourlyRate, 50);
  assert.equal(snapshot.themeMode, undefined);
  assert.equal(snapshot.workPlan, undefined);
  // Mutating the live settings afterwards must not leak into the snapshot.
  const live = clone(oldSettings);
  const frozen = C.settingsSnapshot(live);
  live.hourlyRate = 999;
  live.deductions[0].percent = 99;
  live.additions.push({ id: 'x', name: 'x', amount: 1 });
  assert.equal(frozen.hourlyRate, 40);
  assert.equal(frozen.deductions[0].percent, 10);
  assert.equal(frozen.additions.length, 1);
  assert.equal(C.settingsSnapshot(null), null);
  assert.equal(C.settingsSnapshot({}), null);
});

test('attachSettingsSnapshot writes once and never overwrites', () => {
  const month = { days: {} };
  assert.equal(C.attachSettingsSnapshot(month, oldSettings), true);
  assert.equal(month.settingsSnapshot.hourlyRate, 40);
  // Settings changed mid-month: a later write must keep the original snapshot.
  assert.equal(C.attachSettingsSnapshot(month, newSettings), false);
  assert.equal(month.settingsSnapshot.hourlyRate, 40);
  assert.equal(month.settingsSnapshot.deductions[0].percent, 10);
});

test('settingsForMonth: snapshot wins, missing snapshot falls back to current', () => {
  const withSnapshot = { days: oneDay, settingsSnapshot: C.settingsSnapshot(oldSettings) };
  const effective = C.settingsForMonth(withSnapshot, newSettings);
  assert.equal(effective.hourlyRate, 40);
  assert.equal(effective.deductions[0].percent, 10);
  // Non-pay fields still come from the current settings.
  assert.equal(effective.themeMode, 'dark');

  const legacy = { days: oneDay }; // created before snapshots existed
  assert.equal(C.settingsForMonth(legacy, newSettings), newSettings);
  assert.equal(C.settingsForMonth(null, newSettings), newSettings);
  assert.equal(C.settingsForMonth({ settingsSnapshot: 'corrupt' }, newSettings), newSettings);
  assert.equal(C.settingsForMonth({ settingsSnapshot: [1, 2] }, newSettings), newSettings);
});

test('settingsForMonth: a partial/corrupt snapshot falls back per field', () => {
  const partial = { days: oneDay, settingsSnapshot: { hourlyRate: 40, deductions: 'corrupt' } };
  const effective = C.settingsForMonth(partial, newSettings);
  assert.equal(effective.hourlyRate, 40); // from the snapshot
  assert.equal(effective.regularHours, 7); // absent -> current
  assert.deepEqual(effective.deductions, newSettings.deductions); // corrupt -> current
  assert.deepEqual(effective.additions, newSettings.additions);
});

test('summary calculation uses the month snapshot, not current settings', () => {
  const month = { days: clone(oneDay), settingsSnapshot: C.settingsSnapshot(oldSettings) };
  const calc = C.computeMonth(month, C.settingsForMonth(month, newSettings));
  assert.equal(calc.hoursGross, 320); // 8h * 40, not 50
  assert.equal(calc.gross, 520); // + 200 travel from the snapshot, not 300
  assert.equal(calc.totalDeductions, 52); // 10% from the snapshot, not 20%
  assert.equal(calc.net, 468);

  const legacy = { days: clone(oneDay) };
  const legacyCalc = C.computeMonth(legacy, C.settingsForMonth(legacy, newSettings));
  assert.equal(legacyCalc.hoursGross, 412.5); // fallback: current settings (7 regular + 1h at 125%, rate 50)
});

// Runs the real mutateMonth against an in-memory kv store.
function monthStore({ saved = null, settings = clone(oldSettings) } = {}) {
  const db = saved ? { 'attendance:2026-09': clone(saved) } : {};
  const c = vm.createContext({
    currentUserId: 'owner', currentDate: new Date(2026, 8, 15),
    settings, monthData: { days: {} }, AttendanceCalc: C,
    AttendanceRecords: require('../records.js'), deepClone: clone,
    monthKey: d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
    writeInitialCache() {}, console: quiet,
    kvGetStrict: async key => clone(db[key] || null),
    kvSet: async (key, value) => { db[key] = clone(value); return true; }
  });
  vm.runInContext(section('async function mutateMonth(', '// ---- active shift'), c);
  return { c, db };
}
const addDay = m => { m.days['2026-09-01'] = { type: 'work', in: '08:00', out: '16:00', brk: 0 }; };

test('mutateMonth: a brand-new month record is created with a snapshot', async () => {
  const h = monthStore();
  await h.c.mutateMonth('2026-09', addDay);
  const saved = h.db['attendance:2026-09'];
  assert.equal(saved.settingsSnapshot.hourlyRate, 40);
  assert.equal(saved.settingsSnapshot.deductions[0].percent, 10);
  assert.equal(saved.settingsSnapshot.additions[0].amount, 200);
});

test('mutateMonth: later writes never overwrite the snapshot, even after a settings change', async () => {
  const h = monthStore();
  await h.c.mutateMonth('2026-09', addDay);
  h.c.settings = clone(newSettings); // rate/deductions changed mid-month
  await h.c.mutateMonth('2026-09', m => { m.days['2026-09-02'] = { type: 'sick' }; });
  const saved = h.db['attendance:2026-09'];
  assert.equal(saved.settingsSnapshot.hourlyRate, 40);
  assert.equal(saved.settingsSnapshot.deductions[0].percent, 10);
  assert.ok(saved.days['2026-09-02']);
});

test('mutateMonth: an existing month without a snapshot is left as-is (no backfill)', async () => {
  const h = monthStore({ saved: { days: clone(oneDay) }, settings: clone(newSettings) });
  await h.c.mutateMonth('2026-09', m => { m.days['2026-09-02'] = { type: 'sick' }; });
  const saved = h.db['attendance:2026-09'];
  assert.equal(saved.settingsSnapshot, undefined);
  assert.ok(saved.days['2026-09-02']);
});

test('mutateMonth: a failed edit writes nothing, snapshot included', async () => {
  const h = monthStore();
  await assert.rejects(h.c.mutateMonth('2026-09', () => { throw new Error('conflict'); }));
  assert.equal(h.db['attendance:2026-09'], undefined);
});

// Runs the real computeMonth + Excel exports with a capturing XLSX stub.
function exporter({ monthData, allMonths }) {
  const sheets = {};
  const c = vm.createContext({
    currentUserId: 'owner', currentDate: new Date(2026, 8, 15),
    settings: clone(newSettings), monthData: clone(monthData),
    AttendanceCalc: C, deepClone: clone,
    HE_MONTHS: Array.from({ length: 12 }, (_, i) => `M${i + 1}`),
    TAG_LABELS: {}, showToast() {}, console: quiet,
    monthKey: d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
    ensureXLSXLoaded: async () => {},
    getAllMonthsData: async () => clone(allMonths),
    XLSX: {
      utils: {
        aoa_to_sheet: rows => ({ rows }),
        book_new: () => ({ SheetNames: [], Sheets: {} }),
        book_append_sheet: (wb, sheet, name) => { wb.SheetNames.push(name); wb.Sheets[name] = sheet; sheets[name] = sheet.rows; }
      },
      writeFile() {}
    }
  });
  vm.runInContext(section('function computeMonth(', 'async function getAllMonthsData('), c);
  vm.runInContext(section('const SHIFT_HEADER', 'function round2('), c);
  vm.runInContext(section('function round2(', 'function fmtHours('), c);
  vm.runInContext(section('async function exportMonthToExcel(', '// True while the user is typing'), c);
  return { c, sheets };
}
const rowValue = (rows, label) => rows.find(r => r[0] === label)?.[1];

test('single-month Excel export uses the month snapshot (rate, gross, net)', async () => {
  const monthData = { days: clone(oneDay), settingsSnapshot: C.settingsSnapshot(oldSettings) };
  const h = exporter({ monthData, allMonths: {} });
  await h.c.exportMonthToExcel(h.c.computeMonth());
  const summary = h.sheets['סיכום'];
  assert.equal(rowValue(summary, 'שכר שעתי'), 40); // snapshot rate, not current 50
  assert.equal(rowValue(summary, 'שכר ברוטו משוער'), 520);
  assert.equal(rowValue(summary, 'שכר נטו משוער'), 468);
});

test('all-history Excel export: each month by its snapshot, legacy months by current settings', async () => {
  const h = exporter({
    monthData: { days: {} },
    allMonths: {
      '2026-08': { days: { '2026-08-03': { type: 'work', in: '08:00', out: '16:00', brk: 0 } } }, // legacy, no snapshot
      '2026-09': { days: clone(oneDay), settingsSnapshot: C.settingsSnapshot(oldSettings) }
    }
  });
  await h.c.exportAllHistoryToExcel();
  const rows = h.sheets['סיכום חודשי'];
  const august = rows.find(r => r[0] === 'M8 2026');
  const september = rows.find(r => r[0] === 'M9 2026');
  // Legacy August falls back to current settings (7 regular + 1h at 125%):
  // 7*50 + 62.5 + 300 travel = 712.5 gross, 20% deductions.
  assert.equal(august[8], 712.5);
  assert.equal(august[9], 570);
  // September keeps its frozen settings: 8h * 40 + 200, 10% deductions.
  assert.equal(september[8], 520);
  assert.equal(september[9], 468);
  const total = rows.find(r => r[0] === 'סה"כ הכל');
  assert.equal(total[8], 1232.5);
  assert.equal(total[9], 1038);
});

test('insights summary hours use each month snapshot (free-break allowance)', async () => {
  const box = { innerHTML: '', isConnected: true, querySelector: () => null };
  // Current settings have no free break; the month snapshot froze 40 free
  // minutes, so a 40-minute break must not reduce the summarized hours.
  const month = {
    days: { '2026-09-01': { type: 'work', in: '08:00', out: '16:00', brk: 40 } },
    settingsSnapshot: C.settingsSnapshot(oldSettings)
  };
  const c = vm.createContext({
    currentUserId: 'owner', activeTab: 'insights',
    tabScroller: () => ({ scrollTop: 0 }), restoreTabScroll() {},
    document: { getElementById: id => id === 'insightsBody' ? box : null },
    getAllMonthsData: async () => ({ '2026-09': clone(month) }),
    settings: clone(newSettings), deepClone: clone, AttendanceCalc: C,
    AttendanceRecords: require('../records.js'),
    monthKey: d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
    HE_MONTHS: Array.from({ length: 12 }, (_, i) => `M${i + 1}`),
    fmtHours: n => n.toFixed(1), console: quiet
  });
  vm.runInContext(section('let insightsRequestId =', '// Home-screen shortcut'), c);
  await c.renderInsights();
  assert.match(box.innerHTML, /ממוצע שעות ליום<\/span><span class="stat-value mono">8\.0/);
});

test('settingsForMonth: corrupt snapshot numbers fall back per field, valid zeros stay', () => {
  const month = { days: oneDay, settingsSnapshot: {
    hourlyRate: 'x', regularHours: 0, sickDayHours: 0, ot125Hours: -2,
    monthlyCap: null, freeBreakMinutes: 0,
    deductions: [{ id: 'p', name: 'פנסיה', percent: 'x' }, 'junk', { name: 5, percent: 150 }],
    additions: 'corrupt'
  } };
  const effective = C.settingsForMonth(month, newSettings);
  assert.equal(effective.hourlyRate, 50); // corrupt -> current
  assert.equal(effective.regularHours, 7); // zero regular hours is corrupt -> current
  assert.equal(effective.sickDayHours, 0); // legitimate zero stays
  assert.equal(effective.ot125Hours, 1); // negative -> current
  assert.equal(effective.monthlyCap, 100); // null -> current
  assert.equal(effective.freeBreakMinutes, 0); // legitimate zero stays
  assert.deepEqual(effective.deductions.map(d => [d.name, d.percent]), [['פנסיה', 0], ['', 0]]);
  assert.deepEqual(effective.additions, newSettings.additions); // corrupt -> current
  const calc = C.computeMonth(month, effective);
  assert.ok(Number.isFinite(calc.net));
});
