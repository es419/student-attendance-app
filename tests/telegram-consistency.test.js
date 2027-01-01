// Consistency guard between the PWA and the Telegram bot.
//
// The bot (supabase/functions/attendance-telegram/index.ts, Deno) cannot import
// the browser code, so shift rules are deliberately duplicated:
//   - calc.js  is the source of truth for shift/pay calculations,
//   - app.js   DEFAULT_SETTINGS is the source of truth for setting defaults,
//   - the bot  carries a copy of the subset it needs.
// Changing a shift rule means changing both sides in the same PR (and
// redeploying the Edge Function). This test reads the files as text and fails
// when the copies drift apart. Known, intentional differences are listed
// explicitly below; if one of them is fixed, update this file and
// docs/ARCHITECTURE.md ("לוגיקה משותפת אפליקציה–בוט") together.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const read = (rel) => fs.readFileSync(require.resolve(rel), 'utf8');
const appSource = read('../app.js');
// Stage 5a moved push/reminders out of app.js; reminder rules live here now.
const pushSource = read('../push-reminders.js');
const calcSource = read('../calc.js');
const botSource = read('../supabase/functions/attendance-telegram/index.ts');

// Whitespace/quote/number-separator-insensitive view of a source file, so the
// comparisons below are about the rule, not about formatting (60000 vs 60_000).
const norm = (s) => s
  .replace(/(\d)_(?=\d)/g, '$1')
  .replace(/"/g, "'")
  .replace(/\s+/g, '');
const appNorm = norm(appSource);
const pushNorm = norm(pushSource);
const calcNorm = norm(calcSource);
const botNorm = norm(botSource);

// The balanced {...} block that follows `marker` (first occurrence).
function extractBlock(source, marker) {
  const at = source.indexOf(marker);
  assert.ok(at >= 0, `marker not found: ${marker}`);
  const start = source.indexOf('{', at);
  assert.ok(start >= 0, `no block after: ${marker}`);
  let depth = 0;
  let quote = null;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  assert.fail(`unbalanced block after: ${marker}`);
}

function parseValue(raw) {
  const value = raw.trim();
  const quoted = value.match(/^'([^']*)'$/) || value.match(/^"([^"]*)"$/);
  if (quoted) return quoted[1];
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  return { raw: norm(value) }; // arrays/objects: compared by normalized text
}

// Top-level `key: value` entries of an object literal, as text.
function topLevelEntries(objectText) {
  const inner = objectText.slice(1, -1);
  const parts = [];
  let depth = 0;
  let quote = null;
  let current = '';
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (quote) {
      current += ch;
      if (ch === '\\') current += inner[++i] ?? '';
      else if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      current += ch;
    } else if ('{[(<'.includes(ch)) {
      depth++;
      current += ch;
    } else if ('}])>'.includes(ch)) {
      depth--;
      current += ch;
    } else if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current);
  const entries = {};
  for (const part of parts) {
    const match = part.match(/^\s*([A-Za-z_$][\w$]*)\s*:\s*([\s\S]+)$/);
    assert.ok(match, `unparseable entry: ${part.trim()}`);
    entries[match[1]] = parseValue(match[2]);
  }
  return entries;
}

const appDefaults = topLevelEntries(extractBlock(appSource, 'const DEFAULT_SETTINGS ='));
const botDefaults = topLevelEntries(extractBlock(botSource, 'const DEFAULT_SETTINGS ='));

// Settings both sides must agree on. Adding a key to both sides means adding
// it here deliberately; the overlap test below enforces that. deductions and
// additions are shared since the per-month settings snapshot: a month record
// created by the bot must freeze the same defaults the app would have.
const SHARED_SETTING_KEYS = [
  'hourlyRate', 'regularHours', 'sickDayHours', 'ot125Hours', 'monthlyCap',
  'freeBreakMinutes', 'attendanceRemindersEnabled', 'checkOutReminderTime',
  'checkOutRepeatMinutes', 'deductions', 'additions'
];
// Known one-sided defaults (intentional, documented in ARCHITECTURE.md):
// app-only UI/cap-warning settings the bot never reads, and a bot-only
// checkInReminderTime that nothing currently uses (check-in reminders are
// disabled in the app; the bot only defines the default).
const APP_ONLY_SETTING_KEYS = [
  'accentColor', 'capWarnHours', 'hoursFormat', 'themeMode'
];
const BOT_ONLY_SETTING_KEYS = ['checkInReminderTime'];

test('DEFAULT_SETTINGS: shared keys exist on both sides with identical values', () => {
  for (const key of SHARED_SETTING_KEYS) {
    assert.ok(key in appDefaults, `app.js DEFAULT_SETTINGS is missing ${key}`);
    assert.ok(key in botDefaults, `bot DEFAULT_SETTINGS is missing ${key}`);
    assert.deepEqual(botDefaults[key], appDefaults[key],
      `DEFAULT_SETTINGS.${key} drifted: app=${JSON.stringify(appDefaults[key])} bot=${JSON.stringify(botDefaults[key])}`);
  }
});

test('DEFAULT_SETTINGS: no undocumented overlap or one-sided keys', () => {
  const appKeys = Object.keys(appDefaults);
  const botKeys = Object.keys(botDefaults);
  assert.deepEqual(appKeys.filter((k) => botKeys.includes(k)).sort(),
    [...SHARED_SETTING_KEYS].sort());
  assert.deepEqual(appKeys.filter((k) => !botKeys.includes(k)).sort(),
    [...APP_ONLY_SETTING_KEYS].sort());
  assert.deepEqual(botKeys.filter((k) => !appKeys.includes(k)).sort(),
    [...BOT_ONLY_SETTING_KEYS].sort());
});

test('known difference: bot checkInReminderTime default is currently unused', () => {
  // If check-in reminders are ever wired up, both sides need the default and
  // this test (plus the lists above) must be updated instead of drifting.
  assert.equal(botSource.split('checkInReminderTime').length - 1, 1);
  assert.ok(!appSource.includes('checkInReminderTime'));
});

function maxShiftMinutes(source) {
  const match = source.match(/const MAX_SHIFT_MINUTES\s*=\s*([^;]+);/);
  assert.ok(match, 'MAX_SHIFT_MINUTES not found');
  const factors = match[1].split('*').map((f) => Number(f.trim()));
  assert.ok(factors.every((f) => Number.isFinite(f) && f > 0),
    `unexpected MAX_SHIFT_MINUTES expression: ${match[1]}`);
  return { expression: norm(match[1]), minutes: factors.reduce((a, b) => a * b, 1) };
}

test('MAX_SHIFT_MINUTES is identical in calc.js and the bot, messages included', () => {
  const calc = maxShiftMinutes(calcSource);
  const bot = maxShiftMinutes(botSource);
  assert.equal(bot.expression, calc.expression);
  assert.equal(bot.minutes, calc.minutes);
  assert.equal(calc.minutes % 60, 0);
  // User-facing "forgotten shift" texts hardcode the same hour count.
  const hours = `${calc.minutes / 60} שעות`;
  for (const [name, source] of [['calc.js', calcSource], ['app.js', appSource], ['bot', botSource]]) {
    assert.ok(source.includes(hours), `${name} no longer mentions ${hours}`);
  }
  // Both sides treat a shift as forgotten only strictly past the limit.
  // Known difference: calc.js compares elapsed milliseconds, the bot compares
  // whole minutes since check-in in Asia/Jerusalem.
  assert.ok(calcNorm.includes('>MAX_SHIFT_MINUTES*60000'));
  assert.match(botNorm, />MAX_SHIFT_MINUTES(?!\*)/);
});

test('timeToMinutes and minutesBetween implement the same clock arithmetic', () => {
  const body = (source, name) => norm(extractBlock(source, `function ${name}(`));
  // Known difference: calc.js coerces with String(t), the bot relies on its
  // string parameter type. The arithmetic itself must stay identical.
  const stripCoercion = (s) => s.replace(/String\((\w+)\)/g, '$1').replace(/\b(t|value)\b/g, 'VALUE');
  assert.equal(stripCoercion(body(botSource, 'timeToMinutes')),
    stripCoercion(body(calcSource, 'timeToMinutes')));
  assert.equal(body(botSource, 'minutesBetween'), body(calcSource, 'minutesBetween'));
  assert.ok(body(calcSource, 'minutesBetween').includes('%1440'));
});

test('break minutes: sessionBreakMinutes (calc) and breakMinutes (bot) agree', () => {
  // Known differences, normalized away here: calc.js tolerates a missing
  // breaks array ((session.breaks || [])) and uses || for the open-break end,
  // the bot assumes breaks exists and uses ??.
  const unify = (s) => norm(s)
    .replace('(session.breaks||[])', 'session.breaks')
    .replace('b.end||openBreakEnd', 'b.end??openBreakEnd');
  assert.equal(unify(extractBlock(botSource, 'function breakMinutes(')),
    unify(extractBlock(calcSource, 'function sessionBreakMinutes(')));
});

test('dayHours core rule (sick, span cap, excess break) is the same on both sides', () => {
  // Sick day: configured hours, never negative.
  assert.ok(calcNorm.includes('Math.max(0,Number(settings.sickDayHours)||0)'));
  assert.ok(botNorm.includes('Math.max(0,Number(sickDayHours)||0)'));
  // Span: wraps past midnight, empty or over MAX_SHIFT_MINUTES counts as 0.
  assert.ok(calcNorm.includes('m>0&&m<=MAX_SHIFT_MINUTES?m:null'));
  assert.ok(botNorm.includes('wrapped>0&&wrapped<=MAX_SHIFT_MINUTES?wrapped:0'));
  // Only break minutes above the free allowance are deducted.
  assert.ok(calcNorm.includes('constbrk=Number(entry&&entry.brk)||0;'));
  assert.ok(calcNorm.includes('Math.max(0,brk-settings.freeBreakMinutes)'));
  assert.ok(botNorm.includes('Math.max(0,(Number(entry.brk)||0)-freeBreakMinutes)'));
  assert.ok(calcNorm.includes('constmins=Math.max(0,rawSpan-excessBreakMin);'));
  assert.ok(calcNorm.includes('consttotal=mins/60;'));
  assert.ok(botNorm.includes('returnMath.max(0,span-excessBreak)/60;'));
  // Known difference of scope: calc.js also splits regular/125%/150% tiers for
  // pay; the bot's dayHours returns total hours only (month summary).
  const calcDay = calcSource.slice(calcSource.indexOf('function dayHours('),
    calcSource.indexOf('function computeMonth('));
  const botDay = botSource.slice(botSource.indexOf('function dayHours('),
    botSource.indexOf('async function monthText('));
  assert.ok(calcDay.includes('ot125'));
  assert.ok(!botDay.includes('ot125') && !botDay.includes('hourlyRate'));
});

test('accidental-tap clock-out rule exists on both sides', () => {
  // Known difference of formulation: the app compares clock times
  // (minutesBetween === 0), the bot compares date-aware elapsed minutes (< 1).
  assert.ok(appNorm.includes('AttendanceCalc.minutesBetween(checkIn,checkOut)===0'));
  assert.ok(botNorm.includes('if(elapsed<1)'));
});

function sliceBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0 && end > start, `slice not found: ${startMarker}`);
  return source.slice(start, end);
}

test('break reminder: same lead time, threshold and message on both sides', () => {
  const appPart = sliceBetween(pushSource, 'async function scheduleBreakReminder(',
    'async function cancelBreakReminder(');
  const botPart = sliceBetween(botSource, 'async function scheduleBreakReminder(',
    'async function cancelReminder(');
  const leadOf = (part, pattern) => {
    const match = part.match(pattern);
    assert.ok(match, `break-reminder pattern not found: ${pattern}`);
    return Number(match[1]);
  };
  const leads = [
    leadOf(appPart, /settings\.freeBreakMinutes\s*<=\s*(\d+)/),
    leadOf(appPart, /\(settings\.freeBreakMinutes\s*-\s*(\d+)\)\s*\*\s*60000/),
    leadOf(botPart, /freeBreakMinutes\s*<=\s*(\d+)/),
    leadOf(botPart, /\(freeBreakMinutes\s*-\s*(\d+)\)\s*\*\s*60_000/)
  ];
  assert.ok(leads.every((lead) => lead === leads[0]),
    `break-reminder lead times drifted: ${leads.join(', ')}`);
  const message = `עוד${leads[0]}דקותוההפסקהשלך(\${freeBreakMinutes}דק')מסתיימת`;
  assert.ok(norm(appPart).replaceAll('settings.freeBreakMinutes', 'freeBreakMinutes').includes(message));
  assert.ok(norm(botPart).includes(message));
});

test('attendance reminder messages and check-out fallback/repeat agree', () => {
  const appMessages = topLevelEntries(extractBlock(pushSource, 'const ATTENDANCE_REMINDER_MESSAGES ='));
  const botMessages = topLevelEntries(extractBlock(botSource, 'const ATTENDANCE_REMINDER_MESSAGES ='));
  assert.deepEqual(botMessages, appMessages);
  // Same fallback when checkOutReminderTime is missing, same repeat parsing.
  assert.ok(pushNorm.includes('parseClockTime(settings.checkOutReminderTime,{hour:16,minute:0})'));
  assert.ok(botNorm.includes("String(settings.checkOutReminderTime||'16:00')"));
  assert.ok(pushNorm.includes('Math.max(0,Number(settings.checkOutRepeatMinutes)||0)'));
  assert.ok(botNorm.includes('Math.max(0,Number(settings.checkOutRepeatMinutes)||0)'));
  // Known difference: if the check-out target already passed, the app can
  // still schedule the repeat reminder, while the bot schedules neither.
  // The app also validates the HH:MM shape (parseClockTime); the bot does not.
  assert.ok(pushNorm.includes('if(first.getTime()>Date.now())'));
  assert.ok(pushNorm.includes('if(repeatMinutes>0){constsecond=newDate(first.getTime()+repeatMinutes*60000);if(second.getTime()>Date.now())'));
  const botPart = norm(sliceBetween(botSource, 'async function scheduleTelegramClockOutReminders(',
    'async function performAction('));
  assert.ok(botPart.indexOf('if(deltaMinutes>0)') >= 0);
  assert.ok(botPart.indexOf('if(deltaMinutes>0)') < botPart.indexOf('if(repeatMinutes>0)'));
});

test('settings snapshot: same frozen fields and creation-only rule on both sides', () => {
  const fields = (source) => {
    const match = source.match(/SETTINGS_SNAPSHOT_FIELDS\s*=\s*\[([^\]]*)\]/);
    assert.ok(match, 'SETTINGS_SNAPSHOT_FIELDS not found');
    return [...match[1].matchAll(/'([A-Za-z]+)'|"([A-Za-z]+)"/g)].map(m => m[1] || m[2]);
  };
  assert.deepEqual(fields(botSource), fields(calcSource));
  // Both sides attach the snapshot only to a brand-new month record and never
  // overwrite/backfill an existing one.
  assert.ok(appNorm.includes('if(!saved)AttendanceCalc.attachSettingsSnapshot(latest,settings)'));
  assert.ok(botNorm.includes('if(isNewMonth&&monthData.settingsSnapshot===undefined)'));
  // Both sides read a month through its snapshot with a current-settings fallback.
  assert.ok(appNorm.includes('AttendanceCalc.settingsForMonth(md,settings)'));
  assert.ok(botNorm.includes('settingsForMonth(state.monthData,state.settings)'));
});
