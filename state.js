// state.js — explicit contract for the mutable state shared across the
// classic (non-module) scripts. index.html loads this file before
// planner-ui.js, enhancements.js and app.js, so every declaration below is
// initialized before any consumer script runs; consumers only read/write
// these bindings inside functions and event handlers, never at load time.
//
// This file intentionally contains declarations only: no DOM, no network,
// no storage and no logic. Defaults are identical to the declarations that
// previously lived in app.js / enhancements.js / planner-ui.js.
//
// Not moved here (deliberately): monthChangeBusy, insightsRequestId and
// foregroundRefreshPromise stay in app.js because tests/reliability.test.js
// extracts app.js sections anchored on those declarations via node:vm.
// Constants and helpers (HE_MONTHS, TAG_LABELS, monthKey, $, ...) also stay
// in app.js — they are not mutable state.

// Core session/month state (previously declared in app.js).
let settings = null;
let currentDate = new Date();
let monthData = { days: {} }; // { "YYYY-MM-DD": { type, in, out, brk } }
let payslipActual = { gross: null, net: null };
let viewMode = 'list'; // 'calendar' | 'list'
let activeTab = 'today'; // 'today' | 'shifts' | 'insights'
let payslipOpen = false;
let activeSession = null; // { date, checkIn, breaks:[{start,end|null}] } — persisted while a shift is running
let currentUserId = null;

// Busy flags read across files (enhancements.js isUpdateSafe) but owned by
// app.js flows. monthChangeBusy stays in app.js — see the header note.
let shiftActionBusy = false;
let settingsSaving = false;

// Editor / filter / draft state (previously declared in enhancements.js,
// read and written by app.js).
let shiftSearch = '';
let shiftFilter = 'all';
let salaryDetailsOpen = false;
let entryOriginalDate = null;
let entryEntrySnapshot = null;
let historyBusy = false;
let reportBusy = false;
let entrySaving = false;
let settingsDirty = false;
let payslipDirty = false;
let payslipDraft = null;

// Save/sync indicator state (previously declared in enhancements.js).
let savePending = 0;
let lastSaveState = 'idle';
let lastSavedAt = null;

// Work-plan planner state (previously declared in planner-ui.js).
let plannerOpen = false;
let plannerSaving = false;
