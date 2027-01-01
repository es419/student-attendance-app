const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

// The classic scripts share one global scope, so load order in index.html
// is a contract: state.js must declare the shared mutable state before any
// consumer (planner-ui.js / enhancements.js / app.js) runs, and app.js must
// stay after the files whose functions it calls during bootstrap.
const EXPECTED_ORDER = [
  'vendor/supabase.js',
  'calc.js',
  'planner.js',
  'state.js',
  'planner-ui.js',
  'release.js',
  'records.js',
  'report.js',
  'enhancements.js',
  'updates.js',
  'viewport.js',
  'push-reminders.js',
  'app.js',
  'polish.js'
];

test('index.html loads scripts in the contracted order', () => {
  const html = read('index.html');
  const scripts = [...html.matchAll(/<script src="([^"?]+)(?:\?[^"]*)?"><\/script>/g)]
    .map(m => m[1]);
  assert.deepEqual(scripts, EXPECTED_ORDER);
  assert.ok(scripts.indexOf('state.js') < scripts.indexOf('planner-ui.js'));
  assert.ok(scripts.indexOf('state.js') < scripts.indexOf('enhancements.js'));
  assert.ok(scripts.indexOf('state.js') < scripts.indexOf('app.js'));
  assert.ok(scripts.indexOf('push-reminders.js') < scripts.indexOf('app.js'));
});

// Every name state.js owns. Each must be declared exactly once across the
// app-layer scripts: a second top-level let/const of the same name in
// another classic script is a SyntaxError that kills the whole page.
const SHARED_STATE = [
  'settings', 'currentDate', 'monthData', 'payslipActual', 'viewMode',
  'activeTab', 'payslipOpen', 'activeSession', 'currentUserId',
  'shiftActionBusy', 'settingsSaving',
  'shiftSearch', 'shiftFilter', 'salaryDetailsOpen', 'entryOriginalDate',
  'entryEntrySnapshot', 'historyBusy', 'reportBusy', 'entrySaving',
  'settingsDirty', 'payslipDirty', 'payslipDraft',
  'savePending', 'lastSaveState', 'lastSavedAt',
  'plannerOpen', 'plannerSaving'
];

test('shared state is declared once, in state.js only', () => {
  const files = ['state.js', 'push-reminders.js', 'app.js', 'enhancements.js', 'planner-ui.js', 'updates.js', 'polish.js'];
  for (const name of SHARED_STATE) {
    const declaration = new RegExp(`^(?:let|const|var)\\s+${name}\\b`, 'm');
    const owners = files.filter(file => declaration.test(read(file)));
    assert.deepEqual(owners, ['state.js'], `${name} must be declared only in state.js`);
  }
});

test('state.js holds declarations only (no DOM, network or storage)', () => {
  const source = read('state.js').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(source, /\b(document|window|fetch|localStorage|navigator)\b/);
  assert.doesNotMatch(source, /\bfunction\b|=>/);
});

// reliability.test.js extracts app.js sections anchored on these
// declarations with node:vm, so they deliberately stay in app.js instead
// of moving to state.js. If they ever move, update that test first.
test('vm-anchored declarations stay in app.js', () => {
  const app = read('app.js');
  for (const anchor of ['let insightsRequestId =', 'let monthChangeBusy =', 'let foregroundRefreshPromise =']) {
    assert.ok(app.includes(anchor), `app.js must keep the vm anchor: ${anchor}`);
  }
});
