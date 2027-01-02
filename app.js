const SUPABASE_URL = 'https://ojzemdselyxxscbbvssm.supabase.co';
const SUPABASE_KEY = 'sb_publishable_IVQ2kJsIMv7nA-PxZkK23A_FkTbXkeZ';
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
// Password-recovery links land back here with type=recovery (implicit flow:
// in the hash; PKCE: in the query). Capture it now, before supabase-js
// parses and strips the URL, so bootstrap can show "set a new password"
// instead of silently opening the app on the recovery session. An expired
// link comes back with error params instead of a session.
const authReturnParams = (() => {
  try{
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const query = new URLSearchParams(window.location.search);
    return {
      isRecovery: hash.get('type') === 'recovery' || query.get('type') === 'recovery',
      hasError: Boolean(hash.get('error') || query.get('error'))
    };
  }catch(e){
    return { isRecovery: false, hasError: false };
  }
})();
const VAPID_PUBLIC_KEY = 'BAevMi3SdJM6bns7zX37-eFKmfHK_e7zdq4v4uEth0s-xi56IDqntJjZYky4bRJKTxvcv4A8m_R1Fs-oRV_MYxc';

// Load the Excel export library only when actually needed, instead of on every page visit
let xlsxLoadPromise = null;
function ensureXLSXLoaded(){
  if(typeof XLSX !== 'undefined') return Promise.resolve();
  if(xlsxLoadPromise) return xlsxLoadPromise;
  xlsxLoadPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'vendor/xlsx.full.min.js';
    s.onload = () => resolve();
    s.onerror = () => { xlsxLoadPromise = null; reject(new Error('failed to load xlsx')); };
    document.head.appendChild(s);
  });
  return xlsxLoadPromise;
}

const HE_MONTHS = ['ינואר','פברואר','מרץ','אפריל','מאי','יוני','יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'];

const DEFAULT_SETTINGS = {
  hourlyRate: 39.58,
  regularHours: 8,
  sickDayHours: 0,
  ot125Hours: 2,
  monthlyCap: 120,
  freeBreakMinutes: 40,
  capWarnHours: 10,
  attendanceRemindersEnabled: true,
  checkOutReminderTime: '16:00',
  checkOutRepeatMinutes: 30,
  themeMode: 'system',
  accentColor: 'bronze',
  hoursFormat: 'decimal',
  progressStyle: 'straight',
  deductions: [
    { id: 'pension', name: 'פנסיה', percent: 6 },
    { id: 'keren', name: 'קרן השתלמות', percent: 2.5 },
    { id: 'bituach', name: 'ביטוח לאומי ובריאות', percent: 3.5 }
  ],
  additions: [
    { id: 'travel', name: 'נסיעות', amount: 0 }
  ]
};

// Shared mutable state (settings, currentDate, monthData, activeSession,
// currentUserId, ...) is declared in state.js, loaded before this file.

const $ = (sel) => document.querySelector(sel);

function initialCacheKey(userId){
  return `nc_initial:${userId}:${monthKey(currentDate)}`;
}

function readInitialCache(userId){
  if(!userId) return false;
  try{
    const raw = localStorage.getItem(initialCacheKey(userId));
    if(!raw) return false;
    const cached = JSON.parse(raw);
    if(!cached || typeof cached !== 'object') return false;
    settings = normalizeSettings(cached.settings);
    monthData = cached.monthData || { days:{} };
    payslipActual = normalizePayslip(cached.payslipActual);
    activeSession = cached.activeSession || null;
    applyTheme();
    return true;
  }catch(e){
    return false;
  }
}

function writeInitialCache(userId){
  if(!userId) return;
  try{
    localStorage.setItem(initialCacheKey(userId), JSON.stringify({
      settings, monthData, payslipActual, activeSession, cachedAt: Date.now()
    }));
  }catch(e){ /* cache is best-effort */ }
}
const softHaptic = () => { try{ if(navigator.vibrate) navigator.vibrate(8); }catch(e){} };
const ICONS = {
  login: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4M10 17l5-5-5-5M15 12H3"/></svg>',
  logout: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg>',
  coffee: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M17 8h1a4 4 0 0 1 0 8h-1M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4ZM6 2v2M10 2v2M14 2v2"/></svg>',
  play: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4l14 8-14 8Z"/></svg>',
  trash: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/></svg>',
  edit: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  warn: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0ZM12 9v4M12 17h.01"/></svg>',
  chart: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3v18h18M8 17v-6M13 17V7M18 17v-4"/></svg>',
  folder: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>',
  phone: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/></svg>',
  moon: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/></svg>',
  sun: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'
};
const TAG_LABELS = { remote:'מהבית', holiday:'בחג' };
// One-shot animation flags: render() rebuilds the whole screen, so animations are tied to events, never to existence.
let animateNext = false, transitionNext = false, lastNetShown = null, entryTagValue = '';
let shiftsListStale = false; // the shifts list is only built while its tab is visible
const reducedMotion = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
const monthKey = (d) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
function todayStr(){
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function nowTimeStr(){
  const d = new Date();
  return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
}

let toastTimer = null;
function showToast(msg, opts = {}){
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('has-action', !!opts.action);
  if(opts.action){
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'toast-action';
    b.textContent = opts.action.label;
    b.addEventListener('click', () => {
      clearTimeout(toastTimer);
      t.classList.remove('show');
      opts.action.onClick();
    });
    t.appendChild(b);
  }
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), opts.duration || (opts.action ? 6000 : 2200));
}

// ---- push notifications (break reminders) ----
let swRegistration = null;

function urlBase64ToUint8Array(base64String){
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for(let i = 0; i < rawData.length; ++i){
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function registerServiceWorker(){
  if(!('serviceWorker' in navigator)) return null;
  try{
    // index.html starts registration as early as possible. Reuse that promise here
    // so push notifications and the rest of the app share one registration.
    if(window.__attendanceSwRegistrationPromise){
      swRegistration = await window.__attendanceSwRegistrationPromise;
    }
    if(!swRegistration){
      swRegistration = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
    }
    return swRegistration;
  }catch(e){
    console.error('service worker registration failed', e);
    return null;
  }
}

function pushSupportStatus(){
  if(!('serviceWorker' in navigator) || !('PushManager' in window)) return 'unsupported';
  if(Notification.permission === 'denied') return 'denied';
  return 'ok';
}

async function getCurrentPushSubscription(){
  if(!swRegistration) return null;
  try{
    return await swRegistration.pushManager.getSubscription();
  }catch(e){
    return null;
  }
}

async function refreshPushStatusUI(){
  const statusEl = $('#pushStatusText');
  const btn = $('#pushToggleBtn');
  if(!statusEl || !btn) return;

  const support = pushSupportStatus();
  if(support === 'unsupported'){
    statusEl.textContent = 'הדפדפן הזה לא תומך בהתראות פוש';
    statusEl.className = 'push-status blocked';
    btn.hidden = true;
    return;
  }
  if(support === 'denied'){
    statusEl.textContent = 'ההתראות נחסמו בהגדרות הדפדפן/המכשיר';
    statusEl.className = 'push-status blocked';
    btn.hidden = true;
    return;
  }

  btn.hidden = false;
  const sub = await getCurrentPushSubscription();
  if(sub){
    statusEl.textContent = 'התראות פוש פעילות ✓';
    statusEl.className = 'push-status on';
    btn.textContent = 'בטל התראות פוש';
  } else {
    statusEl.textContent = 'התראות פוש כבויות';
    statusEl.className = 'push-status off';
    btn.textContent = 'הפעל התראות פוש';
  }
}

async function subscribeToPush(){
  if(!swRegistration){
    await registerServiceWorker();
  }
  if(!swRegistration){
    showToast('לא ניתן להפעיל התראות בדפדפן הזה');
    return;
  }
  const permission = await Notification.requestPermission();
  if(permission !== 'granted'){
    showToast('ההרשאה להתראות לא ניתנה');
    await refreshPushStatusUI();
    return;
  }
  try{
    const sub = await swRegistration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
    });
    const raw = sub.toJSON();
    const userId = currentUserId;
    if(!userId) throw new Error('no user');
    const { error } = await supabaseClient.from('push_subscriptions').upsert({
      user_id: userId,
      endpoint: raw.endpoint,
      p256dh: raw.keys.p256dh,
      auth: raw.keys.auth
    }, { onConflict: 'user_id,endpoint' });
    if(error) throw error;
    showToast('התראות פוש הופעלו');
    refreshAttendanceReminderSchedule();
  }catch(e){
    console.error(e);
    showToast('שגיאה בהפעלת ההתראות');
  }
  await refreshPushStatusUI();
}

async function unsubscribeFromPush(){
  const sub = await getCurrentPushSubscription();
  if(sub){
    try{
      const endpoint = sub.endpoint;
      await sub.unsubscribe();
      const userId = currentUserId;
      if(userId){
        await supabaseClient.from('push_subscriptions').delete().eq('user_id', userId).eq('endpoint', endpoint);
      }
    }catch(e){
      console.error(e);
    }
  }
  showToast('התראות פוש כבויות');
  await refreshPushStatusUI();
}

async function scheduleBreakReminder(){
  // Only worth scheduling if there's meaningfully more than 10 minutes of free break left
  if(settings.freeBreakMinutes <= 10) return null;
  const sub = await getCurrentPushSubscription();
  if(!sub) return null; // push not enabled — skip silently

  const fireAt = new Date(Date.now() + (settings.freeBreakMinutes - 10) * 60000);
  try{
    const userId = currentUserId;
    if(!userId) return null;
    const { data, error } = await supabaseClient
      .from('break_reminders')
      .insert({
        user_id: userId,
        fire_at: fireAt.toISOString(),
        message: `עוד 10 דקות וההפסקה שלך (${settings.freeBreakMinutes} דק') מסתיימת`
      })
      .select('id')
      .single();
    if(error) throw error;
    return data.id;
  }catch(e){
    console.error('scheduleBreakReminder failed', e);
    return null;
  }
}

async function cancelBreakReminder(reminderId){
  if(!reminderId) return;
  try{
    await supabaseClient.from('break_reminders').delete().eq('id', reminderId).eq('sent', false);
  }catch(e){
    console.error('cancelBreakReminder failed', e);
  }
}

const ATTENDANCE_REMINDER_MESSAGES = {
  checkIn: 'לא שכחת להחתים כניסה?',
  checkOut: 'לא שכחת להחתים יציאה?',
  checkOutRepeat: 'עדיין לא החתמת יציאה'
};

function parseClockTime(value, fallback){
  const match = String(value || '').match(/^(\d{2}):(\d{2})$/);
  if(!match) return fallback;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if(hour > 23 || minute > 59) return fallback;
  return { hour, minute };
}

async function hasPushSubscription(){
  return !!(await getCurrentPushSubscription());
}

async function cancelAttendanceReminderMessages(messages){
  if(!currentUserId || !messages.length) return;
  try{
    await supabaseClient
      .from('break_reminders')
      .delete()
      .eq('user_id', currentUserId)
      .eq('sent', false)
      .in('message', messages);
  }catch(e){
    console.error('cancelAttendanceReminderMessages failed', e);
  }
}

async function scheduleCheckInReminders(){
  if(!currentUserId) return;
  // Check-in reminders are disabled. Remove any unsent reminders left by older app versions.
  await cancelAttendanceReminderMessages([ATTENDANCE_REMINDER_MESSAGES.checkIn]);
}

async function scheduleCheckOutReminders(){
  if(!currentUserId) return;
  await cancelAttendanceReminderMessages([
    ATTENDANCE_REMINDER_MESSAGES.checkOut,
    ATTENDANCE_REMINDER_MESSAGES.checkOutRepeat
  ]);
  if(!settings.attendanceRemindersEnabled || !activeSession || !(await hasPushSubscription())) return;

  const clock = parseClockTime(settings.checkOutReminderTime, { hour:16, minute:0 });
  const [year, month, day] = activeSession.date.split('-').map(Number);
  const first = new Date(year, month - 1, day, clock.hour, clock.minute, 0, 0);
  const repeatMinutes = Math.max(0, Number(settings.checkOutRepeatMinutes) || 0);
  const rows = [];

  if(first.getTime() > Date.now()){
    rows.push({
      user_id: currentUserId,
      fire_at: first.toISOString(),
      message: ATTENDANCE_REMINDER_MESSAGES.checkOut
    });
  }
  if(repeatMinutes > 0){
    const second = new Date(first.getTime() + repeatMinutes * 60000);
    if(second.getTime() > Date.now()){
      rows.push({
        user_id: currentUserId,
        fire_at: second.toISOString(),
        message: ATTENDANCE_REMINDER_MESSAGES.checkOutRepeat
      });
    }
  }
  if(rows.length){
    const { error } = await supabaseClient.from('break_reminders').insert(rows);
    if(error) throw error;
  }
}

// Retired feature: remove its saved assignments and pending pushes on each
// authenticated startup/foreground refresh. Never touch other reminder types.
async function cleanupRetiredReception(){
  const userId = currentUserId;
  if(!userId) return;
  let failed = false;
  for(const [table, column, prefix] of [
    ['kv_store', 'key', 'reception:%'],
    ['break_reminders', 'message', '👔 קבלת קהל · %']
  ]){
    try{
      let query = supabaseClient.from(table).delete().eq('user_id', userId).like(column, prefix);
      if(table === 'break_reminders') query = query.eq('sent', false);
      const { error } = await query;
      if(error) throw error;
    }catch(error){
      failed = true;
      console.error('retired reception cleanup failed', error);
    }
  }
  if(failed && currentUserId === userId) showToast('לא ניתן לבטל את תזכורות קבלת הקהל כרגע. פתח שוב עם חיבור לרשת.');
}

async function refreshAttendanceReminderSchedule(){
  await cleanupRetiredReception();
  try{
    await scheduleCheckInReminders();
    if(activeSession) await scheduleCheckOutReminders();
  }catch(e){
    console.error('refreshAttendanceReminderSchedule failed', e);
  }
}

// ---- monthly hour-cap proximity warning ----
// Reuses the same break_reminders table + cron/Edge Function — just fires immediately (fire_at = now)
// instead of being scheduled ahead of time. Only ever sent once per calendar month.
async function checkCapWarningOnce(){
  if(settings.capWarnHours <= 0) return; // disabled
  if(monthKey(currentDate) !== monthKey(new Date())) return; // only relevant for the real current month
  const sub = await getCurrentPushSubscription();
  if(!sub) return; // push not enabled — nothing to send

  const calc = computeMonth();
  const monthlyCap = AttendanceCalc.settingsForMonth(monthData, settings).monthlyCap;
  const remaining = monthlyCap - calc.rawTotal;
  if(remaining > settings.capWarnHours) return; // not close enough yet

  const thisMonthKey = monthKey(new Date());
  let state = null;
  try{ state = await kvGet('capWarningState'); }catch(e){ /* ignore */ }
  if(state && state.month === thisMonthKey) return; // already warned this month

  try{
    const userId = currentUserId;
    if(!userId) return;
    const { error } = await supabaseClient.from('break_reminders').insert({
      user_id: userId,
      fire_at: new Date().toISOString(),
      message: `שים לב: הגעת ל-${fmtHours(calc.rawTotal)} מתוך ${monthlyCap} שעות החודש`
    });
    if(error) throw error; // not warned yet: a later check may retry
    await kvSet('capWarningState', { month: thisMonthKey });
  }catch(e){
    console.error('checkCapWarning failed', e);
  }
}

let capWarningBusy = false;
async function checkCapWarning(){
  if(capWarningBusy) return; // ticker + clock-out can fire together; warn once
  capWarningBusy = true;
  try{ await checkCapWarningOnce(); } finally{ capWarningBusy = false; }
}

function deepClone(obj){
  return JSON.parse(JSON.stringify(obj));
}

function normalizeSettings(saved = null){
  const source = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  const merged = { ...deepClone(DEFAULT_SETTINGS), ...source };
  // A corrupt numeric field (string, NaN, null, negative, absurd) must never
  // reach the pay math or the settings form: fall back to the default for
  // that field only, keeping every valid sibling. Bounds mirror the save
  // validation; legitimate zeros (sick hours, cap warning off, free break,
  // repeat off) stay zero.
  const num = (value, fallback, { min = 0, max = Infinity, exclusiveMin = false } = {}) => {
    if(value === null || value === undefined || value === '' || typeof value === 'boolean') return fallback;
    const n = Number(value);
    return Number.isFinite(n) && (exclusiveMin ? n > min : n >= min) && n <= max ? n : fallback;
  };
  merged.hourlyRate = num(merged.hourlyRate, DEFAULT_SETTINGS.hourlyRate, { exclusiveMin: true });
  merged.regularHours = num(merged.regularHours, DEFAULT_SETTINGS.regularHours, { exclusiveMin: true, max: 24 });
  merged.sickDayHours = num(merged.sickDayHours, DEFAULT_SETTINGS.sickDayHours, { max: 24 });
  merged.ot125Hours = num(merged.ot125Hours, DEFAULT_SETTINGS.ot125Hours, { max: 24 });
  merged.monthlyCap = num(merged.monthlyCap, DEFAULT_SETTINGS.monthlyCap, { exclusiveMin: true });
  merged.freeBreakMinutes = num(merged.freeBreakMinutes, DEFAULT_SETTINGS.freeBreakMinutes);
  merged.capWarnHours = num(merged.capWarnHours, DEFAULT_SETTINGS.capWarnHours);
  merged.checkOutRepeatMinutes = num(merged.checkOutRepeatMinutes, DEFAULT_SETTINGS.checkOutRepeatMinutes);
  const rows = (value, fallback, amountField, amountMax) => {
    if(!Array.isArray(value)) return deepClone(fallback);
    return value.filter(item => item && typeof item === 'object' && !Array.isArray(item)).map((item, i) => ({
      ...item,
      id: typeof item.id === 'string' && item.id ? item.id : `row-${i}`,
      name: typeof item.name === 'string' && item.name.trim() ? item.name : (amountField === 'percent' ? 'רכיב' : 'תוספת'),
      [amountField]: num(item[amountField], 0, { max: amountMax })
    }));
  };
  merged.deductions = rows(merged.deductions, DEFAULT_SETTINGS.deductions, 'percent', 100);
  merged.additions = rows(merged.additions, DEFAULT_SETTINGS.additions, 'amount', Infinity);
  if(!['system','dark','light'].includes(merged.themeMode)) merged.themeMode = DEFAULT_SETTINGS.themeMode;
  if(!['bronze','copper','teal'].includes(merged.accentColor)) merged.accentColor = DEFAULT_SETTINGS.accentColor;
  if(!['decimal','clock'].includes(merged.hoursFormat)) merged.hoursFormat = DEFAULT_SETTINGS.hoursFormat;
  if(!['straight','wavy','segmented','dots','gradient'].includes(merged.progressStyle)) merged.progressStyle = 'straight';
  merged.attendanceRemindersEnabled = typeof merged.attendanceRemindersEnabled === 'boolean'
    ? merged.attendanceRemindersEnabled : DEFAULT_SETTINGS.attendanceRemindersEnabled;
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(merged.checkOutReminderTime || '')) merged.checkOutReminderTime = DEFAULT_SETTINGS.checkOutReminderTime;
  if(merged.workPlan !== undefined && (!merged.workPlan || typeof merged.workPlan !== 'object' || Array.isArray(merged.workPlan))) delete merged.workPlan;
  return merged;
}

function normalizePayslip(value = null){
  const amount = raw => raw === null || raw === undefined || raw === '' || !Number.isFinite(Number(raw)) || Number(raw) < 0 ? null : Number(raw);
  return { gross: amount(value?.gross), net: amount(value?.net) };
}

// ---- Supabase key-value storage ----
async function kvSelect(userId, key){
  const { data, error } = await supabaseClient
    .from('kv_store')
    .select('value')
    .eq('user_id', userId)
    .eq('key', key)
    .maybeSingle();
  if(error) throw error;
  return data ? data.value : null;
}

async function kvGet(key){
  try{
    const userId = currentUserId;
    if(!userId) return null;
    return await kvSelect(userId, key);
  }catch(e){
    console.error('kvGet error', e);
    return null;
  }
}

async function kvGetStrict(key){
  const userId = currentUserId;
  if(!userId) throw new Error('No authenticated user');
  return kvSelect(userId, key);
}

async function kvSet(key, value){
  beginSave();
  try{
    const userId = currentUserId;
    if(!userId) throw new Error('No authenticated user');
    const { error } = await supabaseClient
      .from('kv_store')
      .upsert({ user_id: userId, key, value, updated_at: new Date().toISOString() }, { onConflict: 'user_id,key' });
    if(error) throw error;
    endSave(true);
    return true;
  }catch(e){
    console.error('kvSet error', e);
    endSave(false);
    return false;
  }
}

async function kvDelete(key){
  beginSave();
  try{
    const userId = currentUserId;
    if(!userId) throw new Error('No authenticated user');
    const { error } = await supabaseClient.from('kv_store').delete().eq('user_id', userId).eq('key', key);
    if(error) throw error;
    endSave(true);
    return true;
  }catch(e){
    console.error('kvDelete error', e);
    endSave(false);
    return false;
  }
}

// ---- Telegram companion ----
const TELEGRAM_LINK_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TELEGRAM_LINK_CODE_LENGTH = 12;
function makeTelegramLinkCode(){
  const alphabet = TELEGRAM_LINK_CODE_ALPHABET;
  const bytes = new Uint8Array(TELEGRAM_LINK_CODE_LENGTH);
  crypto.getRandomValues(bytes);
  // 32-char alphabet: byte % 32 is uniform, no modulo bias.
  return Array.from(bytes, b => alphabet[b % alphabet.length]).join('');
}

async function getTelegramLink(){
  if(!currentUserId) return null;
  try{
    const { data, error } = await supabaseClient
      .from('telegram_links')
      .select('telegram_username,telegram_first_name,linked_at')
      .eq('user_id', currentUserId)
      .maybeSingle();
    if(error) throw error;
    return data || null;
  }catch(e){
    console.error('getTelegramLink error', e);
    return null;
  }
}

async function refreshTelegramUI(){
  const status = $('#telegramStatusText');
  const connectBtn = $('#telegramConnectBtn');
  const disconnectBtn = $('#telegramDisconnectBtn');
  const box = $('#telegramLinkBox');
  if(!status || !connectBtn || !disconnectBtn || !box) return;

  status.textContent = 'בודק סטטוס…';
  try{
    const link = await getTelegramLink();
    if(link){
      const name = link.telegram_username ? `@${link.telegram_username}` : (link.telegram_first_name || 'חשבון Telegram');
      status.textContent = `Telegram מחובר: ${name} ✓`;
      status.className = 'push-status on';
      connectBtn.hidden = true;
      disconnectBtn.hidden = false;
      box.hidden = true;
    }else{
      status.textContent = 'Telegram עדיין לא מחובר';
      status.className = 'push-status off';
      connectBtn.hidden = false;
      disconnectBtn.hidden = true;
    }
  }catch(e){
    status.textContent = 'לא ניתן לבדוק את חיבור Telegram';
    status.className = 'push-status blocked';
  }
}

async function createTelegramLinkCode(){
  if(!currentUserId){
    showToast('החיבור לחשבון עדיין לא מוכן. סגור ופתח את האפליקציה ונסה שוב.');
    return;
  }

  const button = $('#telegramConnectBtn');
  if(button) button.disabled = true;
  const code = makeTelegramLinkCode();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  try{
    const { error } = await supabaseClient.from('telegram_link_codes').upsert({
      user_id: currentUserId,
      code,
      expires_at: expiresAt,
      created_at: new Date().toISOString()
    }, { onConflict: 'user_id' });
    if(error) throw error;
    $('#telegramLinkCommand').textContent = `/link ${code}`;
    $('#telegramLinkBox').hidden = false;
    showToast('קוד חיבור נוצר ל-10 דקות');
  }catch(e){
    console.error('createTelegramLinkCode error', e);
    showToast('לא הצלחנו ליצור קוד. ודא שהעדכון ב-Supabase הותקן.');
  }finally{
    if(button) button.disabled = false;
  }
}

async function disconnectTelegram(){
  if(!currentUserId) return;
  try{
    const { error } = await supabaseClient.from('telegram_links').delete().eq('user_id', currentUserId);
    if(error) throw error;
    $('#telegramLinkBox').hidden = true;
    showToast('Telegram נותק');
    await refreshTelegramUI();
  }catch(e){
    console.error('disconnectTelegram error', e);
    showToast('שגיאה בניתוק Telegram');
  }
}

const HEADER_ICON_MAP = {
  bronze: 'icon-192.png',
  copper: 'icon-header-copper.png',
  teal: 'icon-header-teal.png'
};

function applyTheme(){
  let resolvedTheme = settings.themeMode || 'dark';
  if(resolvedTheme === 'system'){
    resolvedTheme = (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
  }
  document.documentElement.setAttribute('data-theme', resolvedTheme);
  document.documentElement.style.colorScheme = resolvedTheme;
  const accent = settings.accentColor || 'bronze';
  document.documentElement.setAttribute('data-accent', accent);
  document.documentElement.setAttribute('data-progress', settings.progressStyle || 'straight');

  // Update every theme-color meta (plain + light/dark media variants) so
  // browser/PWA chrome follows the in-app theme, not only the OS theme.
  document.querySelectorAll('meta[name="theme-color"]').forEach(meta =>
    meta.setAttribute('content', resolvedTheme === 'dark' ? '#0f161d' : '#eef2f5'));

  try{
    localStorage.setItem('nc_theme_cache', JSON.stringify({ themeMode: settings.themeMode, accentColor: settings.accentColor }));
  }catch(e){ /* localStorage unavailable */ }

  const iconSrc = HEADER_ICON_MAP[accent] || HEADER_ICON_MAP.bronze;
  document.querySelectorAll('img.brand-mark').forEach(img => {
    if(!img.src.endsWith(iconSrc)) img.src = iconSrc;
  });
}

// React live if the OS appearance changes while the app is open (only matters when mode is 'system')
if(window.matchMedia){
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if(settings && settings.themeMode === 'system') applyTheme();
  });
}

async function saveSettingsToStorage(next = settings){
  // Keep the current screen/cache authoritative until the server accepts the draft.
  const userId = currentUserId;
  const latest = normalizeSettings(await kvGetStrict('settings'));
  if(userId !== currentUserId) throw new Error('Account changed during settings save');
  const merged = { ...latest, ...next, workPlan: latest.workPlan };
  if(!await kvSet('settings', merged)) throw new Error('Failed to save settings');
  if(userId !== currentUserId) throw new Error('Account changed during settings save');
  settings = merged;
  writeInitialCache(currentUserId);
  applyTheme();
}

// Settings changes apply to the UI immediately (optimistically) and persist
// in the background, in order, so a slow server round-trip never makes the
// settings screen feel stuck. Still-pending optimistic changes are re-applied
// on top of each server-confirmed state so nothing flickers back.
let settingsSaveChain = Promise.resolve();
let settingsSavePending = 0;
const pendingSettingsPartials = [];
function queueSettingsTask(task, onError){
  settingsSavePending++;
  settingsSaving = true;
  const run = settingsSaveChain.then(async () => {
    try{ await task(); }
    catch(e){ console.error('settings save failed', e); if(onError) onError(e); }
    finally{
      settingsSavePending--;
      if(settingsSavePending === 0) settingsSaving = false;
      for(const partial of pendingSettingsPartials) settings = { ...settings, ...partial };
      applyTheme();
      if(typeof updateThemeButtonsUI === 'function') updateThemeButtonsUI();
      renderUnlessEditing();
    }
  });
  settingsSaveChain = run;
  return run;
}
function queueSettingsSave(next, onError){
  pendingSettingsPartials.push(next);
  return queueSettingsTask(async () => {
    try{ await saveSettingsToStorage(next); }
    finally{
      const i = pendingSettingsPartials.indexOf(next);
      if(i >= 0) pendingSettingsPartials.splice(i, 1);
    }
  }, onError);
}
function applySettingsOptimistically(next, onError){
  const previous = {};
  for(const key of Object.keys(next)) previous[key] = settings[key];
  settings = { ...settings, ...next };
  applyTheme();
  updateThemeButtonsUI();
  writeInitialCache(currentUserId);
  queueSettingsSave(next, () => {
    // Revert only fields the user has not changed again since.
    const revert = {};
    for(const key of Object.keys(next)) if(settings[key] === next[key]) revert[key] = previous[key];
    if(Object.keys(revert).length){
      settings = { ...settings, ...revert };
      applyTheme();
      updateThemeButtonsUI();
      renderUnlessEditing();
    }
    if(onError) onError();
  });
}

async function loadMonth(d){
  const mk = monthKey(d);
  const userId = currentUserId;
  // strict reads: a network error must not look like an empty month
  const [saved, savedPayslip] = await Promise.all([kvGetStrict(`attendance:${mk}`), kvGetStrict(`payslip:${mk}`)]);
  if(userId !== currentUserId || mk !== monthKey(currentDate)) return false;
  monthData = saved || { days:{} };
  payslipActual = normalizePayslip(savedPayslip);
  return true;
}

// Serialize edits in this tab and re-read the server before each write. Separate
// devices still need a server-side transaction for fully atomic concurrent edits.
async function mutateMonth(mk, mutator){
  const userId = currentUserId;
  const run = async () => {
    if(!userId || userId !== currentUserId) throw new Error('Account changed before month edit');
    const key = `attendance:${mk}`;
    const saved = await kvGetStrict(key);
    const latest = saved || { days:{} };
    if(userId !== currentUserId) throw new Error('Account changed during month edit');
    if(!latest.days || typeof latest.days !== 'object') latest.days = {};
    const before = deepClone(latest.days);
    mutator(latest);
    // Freeze the pay settings into a brand-new month record, once, at creation.
    // An existing record is never given a snapshot retroactively and an
    // existing snapshot is never overwritten — even if the settings changed
    // mid-month, the whole month keeps the settings it started with. Months
    // created before snapshots existed therefore keep falling back to the
    // current settings (see AttendanceCalc.settingsForMonth).
    if(!saved) AttendanceCalc.attachSettingsSnapshot(latest, settings);
    AttendanceRecords.recordChanges(latest, before);
    const ok = await kvSet(key, latest);
    if(!ok) throw new Error('failed to save month');
    if(userId === currentUserId && mk === monthKey(currentDate)){
      monthData = latest;
      writeInitialCache(userId);
    }
    return latest;
  };
  const pending = (mutateMonth.pending || Promise.resolve()).then(run);
  mutateMonth.pending = pending.catch(() => {});
  return pending;
}

// ---- active shift (quick clock in/out + break) ----
// One initial network request: settings + current month + active shift.
async function loadInitialData(userId = currentUserId){
  if(!userId) throw new Error('No authenticated user');

  const requestedMonth = monthKey(currentDate);
  const monthDataKey = `attendance:${requestedMonth}`;
  const payslipKey = `payslip:${requestedMonth}`;
  const { data: rows, error } = await supabaseClient
    .from('kv_store')
    .select('key, value')
    .eq('user_id', userId)
    .in('key', ['settings', monthDataKey, payslipKey, 'activeSession']);

  if(error) throw error;
  if(userId !== currentUserId || requestedMonth !== monthKey(currentDate)) return false;

  const byKey = Object.fromEntries((rows || []).map(row => [row.key, row.value]));
  settings = normalizeSettings(byKey.settings);

  monthData = byKey[monthDataKey] || { days:{} };
  payslipActual = normalizePayslip(byKey[payslipKey]);
  activeSession = byKey.activeSession || null;
  applyTheme();
  writeInitialCache(userId);
  return true;
}

async function saveActiveSession(){
  if(activeSession){
    const ok = await kvSet('activeSession', activeSession);
    if(!ok) showToast('שגיאה בשמירת סטטוס המשמרת');
    if(ok) writeInitialCache(currentUserId);
    return ok;
  }
  const ok = await kvDelete('activeSession');
  if(!ok) showToast('שגיאה בסגירת המשמרת. רענן ונסה שוב');
  if(ok) writeInitialCache(currentUserId);
  return ok;
}

function isOnBreak(){
  if(!activeSession || activeSession.breaks.length === 0) return false;
  const last = activeSession.breaks[activeSession.breaks.length-1];
  return !last.end;
}

let earlierEntryDraft = null;
let editorResolvesSession = false; // the entry editor is being used to close a forgotten shift

async function syncActiveSessionFromCloud(){
  const userId = currentUserId;
  if(!userId) throw new Error('No authenticated user');
  const value = await kvSelect(userId, 'activeSession');
  if(userId !== currentUserId) throw new Error('Account changed during sync');
  activeSession = value;
  writeInitialCache(userId);
}

async function runShiftAction(action){
  if(shiftActionBusy || monthChangeBusy) return;
  shiftActionBusy = true;
  updateShiftBusy();
  // Capture the moment of the press now: the network round-trips below must never
  // move the recorded time.
  const stamp = { time: nowTimeStr(), date: todayStr(), at: Date.now() };
  try{
    // Telegram and another device can change the shift while this PWA is asleep.
    // Re-read the authoritative active session before every attendance mutation.
    await syncActiveSessionFromCloud();
    transitionNext = true; // the next render() morphs smoothly
    await action(stamp);
  }catch(e){
    console.error('shift action failed', e);
    showToast(e.userMessage || 'הפעולה לא נשמרה. בדוק חיבור ונסה שוב.');
    render();
  }finally{
    transitionNext = false;
    shiftActionBusy = false;
    updateShiftBusy();
  }
}

// Ends the running shift: cancels its pending reminders and removes it from the cloud.
async function closeActiveSession(session){
  // A failed delete must leave the shift active and must never report success.
  if(!await kvDelete('activeSession')) throw Object.assign(new Error('Failed to close active shift'), {
    userMessage:'סגירת המשמרת נכשלה. היא עדיין פתוחה; בדוק חיבור ונסה שוב.'
  });
  activeSession = null;
  writeInitialCache(currentUserId);
  await cancelAttendanceReminderMessages([
    ATTENDANCE_REMINDER_MESSAGES.checkOut,
    ATTENDANCE_REMINDER_MESSAGES.checkOutRepeat
  ]);
  for(const b of (session.breaks || [])) await cancelBreakReminder(b.reminderId);
  return true;
}

// Clock in/out haptics. Android/Chromium: navigator.vibrate pattern on
// success (short double pulse in, longer double pulse out).
// iOS Safari/PWA has no Vibration API at all (WebKit never shipped it), so
// the round button carries a transparent native <input type="checkbox"
// switch> label overlay: a real finger tap on it toggles the switch and
// iOS plays its system Taptic tick. Scripted clicks do not tick on modern
// iOS, which is why the overlay must receive the actual tap. Where neither
// works, the visual pulse below is the fallback confirmation.
const CLOCK_HAPTIC_PATTERNS = { in:[18,40,18], out:[32,50,32] };
function clockHaptic(kind){
  try{ if(typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(CLOCK_HAPTIC_PATTERNS[kind] || 18); }catch(e){}
  if(typeof document === 'undefined') return;
  const btn = document.querySelector('.nav-clock-slot .shift-btn.round-primary, .shift-btn.round-primary');
  if(btn){ btn.classList.remove('haptic-pulse'); void btn.offsetWidth; btn.classList.add('haptic-pulse'); }
}

async function clockIn(earlier = null){
  return runShiftAction(async (stamp) => {
    if(activeSession){
      earlierEntryDraft = null;
      render();
      showToast('כבר קיימת משמרת פעילה');
      return;
    }
    if(earlier){
      const error = AttendanceCalc.earlierEntryError(earlier.date, earlier.time, stamp.at);
      if(error){showToast(error);return;}
    }
    const date = earlier ? earlier.date : stamp.date;
    const saved = await kvGetStrict(`attendance:${date.slice(0,7)}`);
    if(saved?.days?.[date]){showToast('כבר קיים רישום בתאריך הזה. אפשר לערוך אותו במסך משמרות');return;}
    activeSession = { date, checkIn: earlier ? earlier.time : stamp.time, breaks: [] };
    if(!(await saveActiveSession())){ activeSession = null; renderShiftWidget(); return; }
    try{
      await cancelAttendanceReminderMessages([ATTENDANCE_REMINDER_MESSAGES.checkIn]);
      await scheduleCheckOutReminders();
    }catch(e){ console.error('reminders failed', e); } // reminders are best-effort
    earlierEntryDraft = null;
    renderShiftWidget();
    if(typeof clockHaptic === 'function') clockHaptic('in');
    showToast('המשמרת התחילה — בהצלחה!');
  });
}

async function startBreak(){
  return runShiftAction(async (stamp) => {
    if(!activeSession){ render(); showToast('אין משמרת פעילה'); return; }
    if(isOnBreak()){ render(); showToast('אתה כבר בהפסקה'); return; }
    activeSession.breaks.push({ start: stamp.time, end: null });
    if(!(await saveActiveSession())){ activeSession.breaks.pop(); renderShiftWidget(); return; }
    renderShiftWidget();
    showToast('יצאת להפסקה');
    // schedule a push reminder for 10 minutes before the free break allowance runs out
    const reminderId = await scheduleBreakReminder();
    if(reminderId){
      activeSession.breaks[activeSession.breaks.length-1].reminderId = reminderId;
      await saveActiveSession();
    }
  });
}

async function endBreak(){
  return runShiftAction(async (stamp) => {
    if(!activeSession){ render(); showToast('אין משמרת פעילה'); return; }
    if(!isOnBreak()){ render(); showToast('אתה לא בהפסקה כרגע'); return; }
    const lastBreak = activeSession.breaks[activeSession.breaks.length-1];
    lastBreak.end = stamp.time;
    if(!(await saveActiveSession())){ lastBreak.end = null; renderShiftWidget(); return; }
    await cancelBreakReminder(lastBreak.reminderId);
    renderShiftWidget();
    showToast('חזרת מהפסקה');
  });
}

async function clockOut(){
  return runShiftAction(async (stamp) => {
    if(!activeSession){ render(); showToast('אין משמרת פעילה'); return; }
    if(AttendanceCalc.isStaleSession(activeSession, stamp.at)){
      // Almost certainly a forgotten clock-out: never guess the end time.
      render();
      showToast('המשמרת פתוחה מעל 16 שעות — הזן שעת יציאה');
      openStaleSessionEditor();
      return;
    }
    const { date, checkIn } = activeSession;
    const checkOut = stamp.time;
    const breaks = activeSession.breaks.map(b => ({ ...b }));
    const lastBreak = breaks[breaks.length - 1];
    if(lastBreak && !lastBreak.end) lastBreak.end = checkOut;
    const totalBreakMin = AttendanceCalc.sessionBreakMinutes({ breaks });

    if(AttendanceCalc.minutesBetween(checkIn, checkOut) === 0){
      // in and out within the same minute: an accidental tap, not a shift
      await closeActiveSession(activeSession);
      render();
      showToast('המשמרת נמשכה פחות מדקה ולא נשמרה');
      return;
    }

    // Save the day first; only then close the running shift. If the save fails the
    // shift stays open and nothing is lost. A shift that crosses midnight is kept.
    const mk = date.slice(0, 7);
    const latest = await mutateMonth(mk, m => {
      const existing = m.days[date];
      if(existing && (existing.type === 'sick' || existing.in !== checkIn)){
        throw Object.assign(new Error('Conflicting day entry'), {
          userMessage:'כבר קיים רישום אחר ליום הזה. המשמרת נשארה פתוחה; תקן את הרישום במסך משמרות.'
        });
      }
      m.days[date] = { ...existing, type:'work', in: checkIn, out: checkOut, brk: totalBreakMin };
    });
    await closeActiveSession(activeSession);

    if(mk !== monthKey(currentDate)){
      currentDate = new Date(date + 'T00:00:00');
      try{ await loadMonth(currentDate); }catch(e){ monthData = latest; }
    }
    render();
    if(typeof clockHaptic === 'function') clockHaptic('out');
    showToast('המשמרת הסתיימה ונשמרה');
    checkCapWarning();
  });
}

async function discardStaleSession(){
  return runShiftAction(async () => {
    if(!activeSession){ render(); return; }
    await closeActiveSession(activeSession);
    renderShiftWidget();
    showToast('המשמרת בוטלה');
  });
}

function openStaleSessionEditor(){
  if(!activeSession) return;
  switchTab('shifts');
  const closedBreaks = AttendanceCalc.sessionBreakMinutes({ breaks: (activeSession.breaks || []).filter(b => b.end) });
  openEntryEditor(null, { date: activeSession.date, in: activeSession.checkIn, out: '', brk: closedBreaks, resolvesSession: true });
}

function lpButton(id, extraClass, label, ariaLabel){
  // Round clock button only: transparent native switch overlay so a real
  // tap ticks the iPhone Taptic Engine (see clockHaptic). aria-hidden and
  // out of the tab order; the button keeps the accessible name/action.
  const hapticSwitch = (extraClass||'').includes('round-primary')
    ? '<label class="haptic-switch" aria-hidden="true"><input type="checkbox" switch tabindex="-1" aria-hidden="true"></label>' : '';
  return `<button id="${id}" class="shift-btn lp ${extraClass||''}" type="button"${ariaLabel ? ` aria-label="${ariaLabel}"` : ''}>
    <svg class="lp-ring" viewBox="0 0 100 100" aria-hidden="true"><circle class="lp-ring-track" cx="50" cy="50" r="48"/><circle class="lp-ring-progress" cx="50" cy="50" r="48"/></svg>
    <span class="lp-fill"></span><span class="lp-label">${label}</span>${hapticSwitch}
  </button>`;
}

function buildShiftWidget(){
  if(!activeSession){
    return `
      <section class="shift-widget idle shift-dock" aria-label="כניסה למשמרת">
        <button type="button" id="earlierEntryToggle" class="earlier-chip" aria-expanded="${!!earlierEntryDraft}" aria-controls="earlierEntryForm">הגעתי קודם</button>
        ${lpButton('clockInBtn','round-primary','כניסה','כניסה עכשיו — החזיקו לחיצה כדי לאשר')}
        <form id="earlierEntryForm" class="earlier-entry earlier-popover" ${earlierEntryDraft ? '' : 'hidden'}>
          <label for="earlierEntryTime">היום בשעה</label>
          <input type="time" id="earlierEntryTime" required value="${escapeHtml(earlierEntryDraft?.time || '')}">
          <button type="submit">אישור</button><button type="button" id="earlierEntryCancel">ביטול</button>
        </form>
      </section>`;
  }
  if(AttendanceCalc.isStaleSession(activeSession, Date.now())){
    const since = `${activeSession.date.slice(8,10)}.${activeSession.date.slice(5,7)} ${activeSession.checkIn}`;
    return `
      <section class="shift-widget stale">
        <div class="shift-status">${ICONS.warn} משמרת פתוחה מאז ${escapeHtml(since)}</div>
        <p class="stale-text">נראה ששכחת להחתים יציאה. הזן את שעת היציאה האמיתית או בטל את המשמרת.</p>
        <div class="shift-actions">
          <button id="resolveStaleBtn" class="shift-btn" type="button">${ICONS.edit} הזן יציאה</button>
          ${lpButton('discardStaleBtn','secondary',ICONS.trash+'בטל משמרת')}
        </div>
        <p class="lp-hint">ביטול משמרת דורש לחיצה ארוכה</p>
      </section>`;
  }
  if(isOnBreak()){
    const b = activeSession.breaks[activeSession.breaks.length-1];
    return `
      <section class="shift-widget on-break">
        <div class="shift-status">${ICONS.coffee}בהפסקה מהשעה ${escapeHtml(b.start)}</div>
        <p id="departureHint" class="departure-hint" aria-live="off">${departureHint()}</p>
        <div class="shift-actions">
          ${lpButton('endBreakBtn','',ICONS.play+'חזרה','חזרה מהפסקה — החזיקו לחיצה כדי לאשר')}
          ${lpButton('clockOutBtn','round-primary','יציאה','סיום משמרת — החזיקו לחיצה כדי לאשר')}
        </div>
        <p class="lp-hint">החזיקו לחיצה כדי לאשר</p>
      </section>`;
  }
  return `
    <section class="shift-widget active">
      <div class="shift-status"><span class="live-dot" aria-hidden="true"></span>במשמרת מהשעה ${escapeHtml(activeSession.checkIn)}</div>
      <div id="shiftElapsed" class="shift-timer mono"></div>
      <p id="departureHint" class="departure-hint" aria-live="off">${departureHint()}</p>
      <div class="shift-actions">
        ${lpButton('startBreakBtn','',ICONS.coffee+'הפסקה','יציאה להפסקה — החזיקו לחיצה כדי לאשר')}
        ${lpButton('clockOutBtn','round-primary','יציאה','סיום משמרת — החזיקו לחיצה כדי לאשר')}
      </div>
      <p class="lp-hint">החזיקו לחיצה כדי לאשר</p>
    </section>`;
}

function tickShiftTimer(){
  if(activeSession && AttendanceCalc.isStaleSession(activeSession, Date.now()) && !document.getElementById('resolveStaleBtn')){
    renderUnlessEditing(); // the shift just crossed the limit while the app was open
    return;
  }
  const departureEl = document.getElementById('departureHint');
  if(departureEl) departureEl.textContent = departureHint();
  const el = document.getElementById('shiftElapsed');
  if(!el || !activeSession || isOnBreak()) return;
  const diffMin = AttendanceCalc.netElapsedMinutes(activeSession, Date.now());
  el.textContent = `${Math.floor(diffMin/60)}:${String(diffMin % 60).padStart(2,'0')}`;
}

// ---- calculation (pure logic lives in calc.js) ----
// Every month calculation (summary, payslip comparison, Excel/PDF export,
// all-history export) goes through here, so a month with a settingsSnapshot
// is always calculated with its own frozen settings and a month without one
// falls back to the current settings.
function computeMonth(monthDataArg){
  const md = monthDataArg || monthData;
  return AttendanceCalc.computeMonth(md, AttendanceCalc.settingsForMonth(md, settings));
}

async function getAllMonthsData(){
    const userId = currentUserId;
    if(!userId) throw new Error('No authenticated user');
    const { data, error } = await supabaseClient
      .from('kv_store')
      .select('key, value')
      .eq('user_id', userId)
      .like('key', 'attendance:%');
    if(error) throw error;
    if(userId !== currentUserId) throw new Error('Account changed during history load');
    const result = {};
    (data || []).forEach(row => {
      const mk = row.key.replace('attendance:', '');
      if(/^\d{4}-(0[1-9]|1[0-2])$/.test(mk)) result[mk] = row.value;
    });
    return result;
}

// ---- rendering ----
const SHIFT_HEADER = ['תאריך','כניסה','יציאה','הפסקה (דק\')','חריגת הפסקה (דק\')','שעות רגילות','שעות 125%','שעות 150%','סה"כ שעות','סוג יום','תגית','הערה'];
function shiftSheetRows(md, calc){
  const dates = Object.keys(md.days || {}).sort();
  const rows = dates.map(date => {
    const e = md.days[date];
    const h = calc.perDay[date];
    return [
      date, e.in || '', e.out || '', e.brk || 0, Math.round(h.excessBreakMin),
      round2(h.regular), round2(h.ot125), round2(h.ot150),
      round2(h.total), e.type === 'sick' ? 'מחלה' : 'עבודה',
      TAG_LABELS[e.tag] || '', e.note || ''
    ];
  });
  const totals = [
    'סה"כ', '', '', '', Math.round(calc.excessBreakMinTotal),
    round2(calc.paidRegular), round2(calc.paidOt125), round2(calc.paidOt150),
    round2(calc.rawTotal), '', '', ''
  ];
  return [SHIFT_HEADER, ...rows, [], totals];
}

function round2(n){ return Number(n.toFixed(2)); }
function fmtHours(h){ return AttendanceRecords.formatHours(h, settings?.hoursFormat); }
function fmtMoney(n){ return '₪' + n.toLocaleString('he-IL',{minimumFractionDigits:0,maximumFractionDigits:0}); }
function fmtMoneyDiff(n){ return `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmtMoney(Math.abs(n))}`; }
function payslipDiff(actual, estimated){
  if(actual === null) return '<span class="comparison-missing">לא הוזן</span>';
  const delta = actual - estimated;
  const label = delta === 0 ? 'תואם' : `${fmtMoneyDiff(delta)} ${delta > 0 ? 'מעל' : 'מתחת'} לאומדן`;
  return `<span class="comparison-diff ${delta > 0 ? 'positive' : delta < 0 ? 'negative' : 'equal'}">${label}</span>`;
}
function buildPayslipCard(calc){
  const actual = normalizePayslip(payslipActual);
  return `<details class="payslip-card" id="payslipDetails" ${payslipOpen ? 'open' : ''}>
    <summary class="payslip-head"><div><h2>השוואה לתלוש</h2><p>${HE_MONTHS[currentDate.getMonth()]} ${currentDate.getFullYear()}</p></div></summary>
    <div class="payslip-inputs">
      <label>ברוטו בתלוש (₪)<input id="actualPayslipGross" type="number" min="0" step="0.01" inputmode="decimal" value="${actual.gross ?? ''}" placeholder="לא הוזן"></label>
      <label>נטו בתלוש (₪)<input id="actualPayslipNet" type="number" min="0" step="0.01" inputmode="decimal" value="${actual.net ?? ''}" placeholder="לא הוזן"></label>
    </div>
    <div class="payslip-table" aria-label="פער בין האומדן לתלוש">
      <div class="payslip-row payslip-row-head"><span>רכיב</span><span>אומדן</span><span>תלוש</span><span>פער</span></div>
      <div class="payslip-row"><strong>ברוטו</strong><span>${fmtMoney(calc.gross)}</span><span>${actual.gross === null ? '—' : fmtMoney(actual.gross)}</span>${payslipDiff(actual.gross,calc.gross)}</div>
      <div class="payslip-row"><strong>נטו</strong><span>${fmtMoney(calc.net)}</span><span>${actual.net === null ? '—' : fmtMoney(actual.net)}</span>${payslipDiff(actual.net,calc.net)}</div>
    </div>
    <div class="payslip-actions"><button type="button" id="savePayslipBtn">שמור השוואה</button><button type="button" id="clearPayslipBtn" class="payslip-clear">נקה</button><button type="button" id="cancelPayslipDraft" class="payslip-clear">בטל שינויים</button></div>
  </details>`;
}

async function exportMonthToExcel(calc){
  const dates = Object.keys(monthData.days).sort();
  if(dates.length === 0){
    showToast('אין עדיין נתונים לחודש הזה לייצוא');
    return;
  }
  try{
    if(typeof XLSX === 'undefined') showToast('טוען את ספריית האקסל…');
    await ensureXLSXLoaded();
  }catch(e){
    showToast('שגיאה בטעינת ספריית האקסל — נסה שוב');
    return;
  }

  const shiftsSheet = XLSX.utils.aoa_to_sheet(shiftSheetRows(monthData, calc));
  shiftsSheet['!cols'] = SHIFT_HEADER.map(() => ({ wch: 15 }));
  shiftsSheet['!views'] = [{ rightToLeft: true }];

  const summaryRows = [
    ['סיכום שכר', `${HE_MONTHS[currentDate.getMonth()]} ${currentDate.getFullYear()}`],
    [],
    ['שכר שעתי', AttendanceCalc.settingsForMonth(monthData, settings).hourlyRate],
    ['ימי מחלה', calc.sickDays],
    ['שעות מחלה (ששולמו)', round2(calc.sickHours)],
    ['שעות רגילות (ששולמו)', round2(calc.paidRegular)],
    ['שעות 125% (ששולמו)', round2(calc.paidOt125)],
    ['שעות 150% (ששולמו)', round2(calc.paidOt150)],
    ['סה"כ שעות בפועל', round2(calc.rawTotal)],
    ['שעות שלא שולמו (חריגת תקרה)', round2(calc.unpaid)],
    [],
    ['שכר משעות עבודה ומחלה', round2(calc.hoursGross)],
    ...calc.additionAmounts.filter(a=>a.amount>0).map(a => [`תוספת: ${a.name}`, round2(a.amount)]),
    ['שכר ברוטו משוער', round2(calc.gross)],
    ...calc.deductionAmounts.map(d => [`ניכוי: ${d.name} (${d.percent}%)`, -round2(d.amount)]),
    [],
    ['שכר נטו משוער', round2(calc.net)]
  ];
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
  summarySheet['!cols'] = [{ wch: 32 }, { wch: 16 }];
  summarySheet['!views'] = [{ rightToLeft: true }];

  const wb = XLSX.utils.book_new();
  wb.Workbook = wb.Workbook || {};
  wb.Workbook.Views = [{ RTL: true }];
  XLSX.utils.book_append_sheet(wb, summarySheet, 'סיכום');
  XLSX.utils.book_append_sheet(wb, shiftsSheet, 'משמרות');

  const filename = `נוכחות-${monthKey(currentDate)}.xlsx`;
  try{
    XLSX.writeFile(wb, filename);
    showToast('הקובץ יוצא בהצלחה');
  }catch(e){
    showToast('שגיאה בייצוא הקובץ');
  }
}

async function exportAllHistoryToExcel(){
  try{
    if(typeof XLSX === 'undefined') showToast('טוען את ספריית האקסל…');
    await ensureXLSXLoaded();
  }catch(e){
    showToast('שגיאה בטעינת ספריית האקסל — נסה שוב');
    return;
  }
  showToast('אוסף את כל ההיסטוריה…');
  let allMonths;
  try{ allMonths = await getAllMonthsData(); }
  catch(e){ console.error('history export failed', e); showToast('לא ניתן לטעון את ההיסטוריה לייצוא. בדוק חיבור ונסה שוב.'); return; }
  const monthKeys = Object.keys(allMonths).sort();
  if(monthKeys.length === 0){
    showToast('אין עדיין נתונים לייצוא');
    return;
  }

  // Sheet 1: one row per month with totals
  const monthlyHeader = ['חודש','ימי מחלה','שעות מחלה','שעות רגילות','שעות 125%','שעות 150%','סה"כ שעות בפועל','שעות לא ששולמו','ברוטו','נטו'];
  const monthlyRows = [];

  const wb = XLSX.utils.book_new();
  wb.Workbook = wb.Workbook || {};
  wb.Workbook.Views = [{ RTL: true }];

  let grandGross = 0, grandNet = 0;
  const usedSheetNames = new Set();

  for(const mk of monthKeys){
    const md = allMonths[mk];
    const calc = computeMonth(md);
    const [y, m] = mk.split('-').map(Number);
    const label = `${HE_MONTHS[m-1]} ${y}`;

    monthlyRows.push([
      label,
      calc.sickDays,
      round2(calc.sickHours),
      round2(calc.paidRegular),
      round2(calc.paidOt125),
      round2(calc.paidOt150),
      round2(calc.rawTotal),
      round2(calc.unpaid),
      round2(calc.gross),
      round2(calc.net)
    ]);
    grandGross += calc.gross;
    grandNet += calc.net;

    // this month's own sheet, same shape as the single-month export
    const monthSheet = XLSX.utils.aoa_to_sheet(shiftSheetRows(md, calc));
    monthSheet['!cols'] = SHIFT_HEADER.map(() => ({ wch: 14 }));
    monthSheet['!views'] = [{ rightToLeft: true }];

    // Excel sheet names: max 31 chars, no \ / ? * [ ] : — and must be unique
    let sheetName = label.slice(0, 31);
    let suffix = 2;
    while(usedSheetNames.has(sheetName)){
      sheetName = `${label.slice(0, 28)} ${suffix}`;
      suffix++;
    }
    usedSheetNames.add(sheetName);

    XLSX.utils.book_append_sheet(wb, monthSheet, sheetName);
  }

  monthlyRows.push([]);
  monthlyRows.push(['סה"כ הכל', '', '', '', '', '', '', '', round2(grandGross), round2(grandNet)]);

  const monthlySheet = XLSX.utils.aoa_to_sheet([monthlyHeader, ...monthlyRows]);
  monthlySheet['!cols'] = monthlyHeader.map(() => ({ wch: 16 }));
  monthlySheet['!views'] = [{ rightToLeft: true }];
  // insert the summary as the first sheet
  XLSX.utils.book_append_sheet(wb, monthlySheet, 'סיכום חודשי');
  wb.SheetNames.unshift(wb.SheetNames.pop());

  try{
    XLSX.writeFile(wb, 'נוכחות-כל-ההיסטוריה.xlsx');
    showToast('הקובץ יוצא בהצלחה');
  }catch(e){
    showToast('שגיאה בייצוא הקובץ');
  }
}

// True while the user is typing or has the entry editor open.
function isUserEditing(){
  if(earlierEntryDraft || payslipDirty) return true;
  if(plannerOpen) return true;
  const overlay = document.getElementById('entryEditorOverlay');
  if(overlay && !overlay.hidden) return true;
  const a = document.activeElement;
  return !!(a && a.closest && a.closest('#mainContent') && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName));
}
let renderPending = false;
function renderUnlessEditing(){
  if(isUserEditing()){ renderPending = true; return; }
  renderPending = false;
  render();
}
function flushPendingRender(){
  if(renderPending && !isUserEditing()){ renderPending = false; render(); }
}
document.addEventListener('focusout', () => setTimeout(flushPendingRender, 250));
const dataFingerprint = () => JSON.stringify([settings, monthData, payslipActual, activeSession]);

// Each tab remembers where it was scrolled to, like a native tab bar does.
const tabScroll = { today: 0, shifts: 0, insights: 0 };
const TAB_ORDER = ['today', 'shifts', 'insights'];
// Each screen owns its scroll area (the page itself never scrolls). On short
// screens the whole panel scrolls instead, so ask the layout which one moves.
function tabScroller(tab = activeTab){
  const panel = document.querySelector(`[data-panel="${tab}"]`);
  const area = panel?.querySelector('.scroll-area');
  return area && getComputedStyle(area).overflowY !== 'visible' ? area : panel;
}
function saveTabScroll(tab = activeTab){
  const el = tabScroller(tab);
  if(el && !document.getElementById('appRoot').hidden && !el.closest('[hidden]')) tabScroll[tab] = el.scrollTop;
}
function restoreTabScroll(tab = activeTab){
  const el = tabScroller(tab);
  if(el) el.scrollTop = tabScroll[tab] || 0;
}

function recentShiftsHTML(calc){
  const dates=Object.keys(monthData.days||{}).sort().reverse().slice(0,3);
  if(!dates.length) return '<p class="recent-empty">עוד אין משמרות החודש</p>';
  return dates.map(date=>{
    const e=monthData.days[date], h=calc.perDay[date]||{total:0,pay:0};
    const weekday=new Date(date+'T00:00:00').toLocaleDateString('he-IL',{weekday:'short'}).replace('יום ','');
    const when=e.type==='sick'?`מחלה · ${fmtHours(h.total)} שעות`:`${escapeHtml(e.in)}–${escapeHtml(e.out)} · ${fmtHours(h.total)} שעות`;
    return `<div class="recent-row"><div><strong>${escapeHtml(weekday)} · ${escapeHtml(date.slice(8,10))}.${escapeHtml(date.slice(5,7))}</strong><span>${when}</span></div><span class="mono">${fmtMoney(h.pay)}</span></div>`;
  }).join('');
}
function expectedFromPlan(plan, calc, monthSettings){
  // Expected = already worked this month + planned from today to month end
  // (dated overrides beat the weekly pattern; see AttendancePlanner.forecast).
  // The monthly target/cap never adds hours to this total.
  const fc = AttendancePlanner.forecast(plan, currentDate, calc.perDay, activeSession, new Date(), monthSettings.freeBreakMinutes);
  const monthPrefix = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-`;
  const days = {};
  for(const [date, entry] of Object.entries(monthData.days || {})){
    if(date.startsWith(monthPrefix)) days[date] = entry;
  }
  for(const row of fc.rows){
    if(days[row.date] || !(row.hours > 0)) continue;
    const endMin = 8 * 60 + Math.round(row.hours * 60);
    const out = `${String(Math.floor(endMin / 60) % 24).padStart(2,'0')}:${String(endMin % 60).padStart(2,'0')}`;
    days[row.date] = { in:'08:00', out, brk:0 };
  }
  const pay = AttendanceCalc.computeMonth({ ...monthData, days }, monthSettings);
  const dayNames = ['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'];
  const breakdown = (fc.breakdown || []).map(part => part.source === 'override'
    ? `שינוי נקודתי ${part.dates.map(d => `${Number(d.slice(8,10))}.${Number(d.slice(5,7))}`).join(', ')}: ${fmtHours(part.hours)}`
    : `${dayNames[part.weekday]} ${fmtHours(part.hours)}×${part.count}`).join(' · ');
  return { hours: fc.expected, actual: fc.actual, remaining: fc.remaining, breakdown, gross: pay.gross, net: pay.net };
}

function expectedMonthHTML(calc, monthSettings){
  if(!settings.workPlan) return '<div class="expected-row expected-empty"><span>שעות צפויות</span><strong>הגדר תכנון עבודה בהגדרות</strong></div>';
  const exp = expectedFromPlan(settings.workPlan, calc, monthSettings);
  const expected = exp;
  return `<div class="expected-row" aria-label="צפי לסוף החודש">
    <div><span>שעות צפויות החודש</span><strong class="mono">${fmtHours(exp.hours)}</strong><small>בפועל ${fmtHours(exp.actual)} + מהיום ${fmtHours(exp.remaining)}</small>${exp.breakdown ? `<small>${exp.breakdown}</small>` : ''}</div>
    <div><span>שכר נטו צפוי</span><strong class="mono">${fmtMoney(expected.net)}</strong><small>ברוטו ${fmtMoney(expected.gross)}</small></div>
  </div>`;
}

function render(){
  transitionNext = false;
  renderNow();
}

function renderNow(){
  const main = $('#mainContent');
  saveTabScroll();
  main.classList.remove('editor-open');
  document.getElementById('entryEditorOverlay')?.remove();
  const calc = computeMonth();
  // Cap/break/sick figures shown for this month use the month's own snapshot
  // when it has one, matching the calculation above.
  const monthSettings = AttendanceCalc.settingsForMonth(monthData, settings);
  const capPct = Math.min(100, (calc.rawTotal / monthSettings.monthlyCap) * 100);
  const overPct = calc.capExceeded ? 100 - (monthSettings.monthlyCap/calc.rawTotal*100) : 0;

  const showList = activeTab === 'shifts';
  shiftsListStale = !showList;
  const dates = showList ? visibleDates(calc) : [];

  main.innerHTML = `
    <div class="tab-panel" data-panel="today" ${activeTab!=='today' ? 'hidden' : ''}>
    <div class="today-body scroll-area">
    ${activeSession ? `<section class="today-status-card">
      <div class="today-status-head"><span>היום</span><span>${new Date().toLocaleDateString('he-IL',{weekday:'long',day:'numeric',month:'long'})}</span></div>
      ${buildShiftWidget()}
    </section>` : `${plannedTodayHint()}${buildShiftWidget()}`}
    <section class="month-summary-card" aria-label="סיכום החודש">
      <div class="month-summary-head"><h2>${HE_MONTHS[currentDate.getMonth()]} ${currentDate.getFullYear()}</h2><span>${calc.capExceeded?'חריגה מהתקרה':`נותרו ${fmtHours(Math.max(0, monthSettings.monthlyCap - calc.rawTotal))} ש׳ לתקרה`}</span></div>
      <div class="month-summary-row">
        <div><span>שעות</span><strong class="mono">${fmtHours(calc.rawTotal)}</strong></div>
        <div><span>ברוטו</span><strong class="mono">${fmtMoney(calc.gross)}</strong></div>
        <div><span>נטו משוער</span><strong class="mono" id="netHero" data-value="${Math.round(calc.net)}">${fmtMoney(calc.net)}</strong></div>
      </div>
      <div class="punch-strip"><div class="punch-fill${animateNext ? ' grow' : ''}"><span style="width:${Math.max(0,capPct-overPct)}%;background:var(--teal)"></span><span style="width:${overPct}%;background:var(--rust)"></span></div><div class="punch-holes"></div></div>
      <div class="cap-label"><span>0</span><span><bdi>${fmtHours(calc.rawTotal)}</bdi> מתוך ${monthSettings.monthlyCap} שעות</span></div>
      ${calc.capExceeded ? `<div class="cap-warning">חרגת מ-${monthSettings.monthlyCap} שעות החודש — כ-${fmtHours(calc.unpaid)} שעות לא ישולמו לפי החוזה.</div>` : ''}
      ${expectedMonthHTML(calc, monthSettings)}
    </section>
    <section class="recent-card"><h2>משמרות אחרונות</h2>${recentShiftsHTML(calc)}</section>
    <details class="today-details">
      <summary>פרטי החודש</summary>
      <div class="ledger-grid">
        <div class="ledger-stat regular"><span class="stat-label">רגילות</span><span class="stat-value mono">${fmtHours(calc.paidRegular)}</span></div>
        <div class="ledger-stat ot125"><span class="stat-label">125%</span><span class="stat-value mono">${fmtHours(calc.paidOt125)}</span></div>
        <div class="ledger-stat ot150"><span class="stat-label">150%</span><span class="stat-value mono">${fmtHours(calc.paidOt150)}</span></div>
        <div class="ledger-stat"><span class="stat-label">סה"כ בפועל</span><span class="stat-value mono">${fmtHours(calc.rawTotal)}</span></div>
      </div>

      ${calc.excessBreakMinTotal > 0 ? `<div class="break-note">${ICONS.coffee}החודש נוכו ${Math.round(calc.excessBreakMinTotal)} דק׳ (${fmtHours(calc.excessBreakMinTotal/60)} ש׳) בגין חריגות הפסקה מעבר ל-${monthSettings.freeBreakMinutes} הדק׳ הפטורות ליום.</div>` : ''}
      ${calc.sickDays > 0 ? `<div class="sick-note">נכללו ${calc.sickDays} ימי מחלה (${fmtHours(calc.sickHours)} שעות), לפי התקן שהוגדר.</div>` : ''}

      <details id="salaryDetails" class="salary-details" ${salaryDetailsOpen?'open':''}><summary>פירוט חישוב השכר</summary><div class="pay-breakdown">
        <div class="pay-row"><span>שכר משעות עבודה ומחלה</span><span class="mono">${fmtMoney(calc.hoursGross)}</span></div>
        ${calc.additionAmounts.filter(a=>a.amount>0).length ? `<div class="additions-list">
          ${calc.additionAmounts.filter(a=>a.amount>0).map(a => `<div class="pay-row"><span>${escapeHtml(a.name)}</span><span class="mono addition">+${fmtMoney(a.amount)}</span></div>`).join('')}
        </div>` : ''}
        <div class="pay-row subtotal"><span>שכר ברוטו משוער</span><span class="mono">${fmtMoney(calc.gross)}</span></div>
        <div class="deductions-list">
          ${calc.deductionAmounts.map(d => `<div class="pay-row"><span>${escapeHtml(d.name)} (${escapeHtml(d.percent)}%)</span><span class="mono">-${fmtMoney(d.amount)}</span></div>`).join('')}
        </div>
      </div></details>
    </details>
    ${buildPayslipCard(calc)}
    </div>
    </div>

    <div class="tab-panel" data-panel="shifts" ${activeTab!=='shifts' ? 'hidden' : ''}>
    <section class="month-select">
      <button id="prevMonth" aria-label="חודש קודם">›</button>
      <span id="monthLabel">${HE_MONTHS[currentDate.getMonth()]} ${currentDate.getFullYear()}</span>
      <button id="nextMonth" aria-label="חודש הבא">‹</button>
    </section>

    <button class="add-entry-trigger" type="button" id="addEntryBtn">＋ הוספת יום</button>

    <div class="entry-editor-overlay" id="entryEditorOverlay" hidden>
    <section class="add-entry entry-editor" role="dialog" aria-modal="true" aria-labelledby="entryEditorTitle">
      <div class="sheet-handle" aria-hidden="true"></div>
      <div class="entry-editor-head"><h2 id="entryEditorTitle">הוספת / עדכון יום עבודה</h2><button type="button" id="entryEditorClose" aria-label="סגירה">✕</button></div>
      <form id="entryForm">
        <label id="entryTemplateLabel">מילוי ממשמרת קודמת<select id="entryTemplate"><option value="">בחר יום להעתקה</option>${templateOptions()}</select></label>
        <label>תאריך <input type="date" id="entryDate" value="${todayStr()}"></label>
        <label>סוג יום
          <select id="entryType">
            <option value="work">יום עבודה</option>
            <option value="sick">מחלה</option>
          </select>
        </label>
        <div class="entry-work-fields" id="entryWorkFields">
          <label>שעת כניסה <input type="time" id="entryIn"></label>
          <label>שעת יציאה <input type="time" id="entryOut"></label>
          <label>הפסקה (דק') <input type="number" id="entryBreak" value="0" min="0" inputmode="numeric"></label>
        </div>
        <label class="entry-note-field">הערה (לא חובה) <input type="text" id="entryNote" maxlength="80" placeholder="למשל: ישיבת צוות"></label>
        <div class="entry-tags" id="entryTags" role="group" aria-label="תגית ליום"><button type="button" data-tag="remote" aria-label="תגית: מהבית" aria-pressed="false">מהבית</button><button type="button" data-tag="holiday" aria-label="תגית: בחג" aria-pressed="false">בחג</button></div>
        <p class="stale-note" id="staleNote" hidden>${ICONS.warn} משמרת שלא נסגרה — הזן את שעת היציאה האמיתית ושמור כדי לסגור אותה.</p>
        <p class="sick-entry-note" id="sickDayNote" hidden>${Number(monthSettings.sickDayHours) > 0 ? `מחלה: ${fmtHours(monthSettings.sickDayHours)} שעות בתעריף רגיל, בתשלום מהיום הראשון.` : 'כדי להזין יום מחלה, הגדירו תחילה את שעות התקן בהגדרות.'}</p>
        <button type="submit">שמור יום</button>
        <div class="entry-secondary-actions"><button type="button" id="duplicateEntryBtn">שכפול ליום אחר</button><button type="button" id="entryHistoryBtn">היסטוריית היום</button></div>
      </form>
    </section>
    </div>

    <section class="entries-list">
      <div class="list-header">
        <h2>המשמרות שלי</h2>
        <div class="list-header-actions">
          <button type="button" id="monthHistoryBtn" class="export-btn">היסטוריה</button>
          <details class="export-menu"><summary>ייצוא</summary><div>
            <button type="button" id="exportPdfBtn">דוח PDF חודשי</button>
            <button type="button" id="exportExcelBtn">אקסל לחודש</button>
            <button type="button" id="exportAllBtn">אקסל לכל ההיסטוריה</button>
          </div></details>
          <div class="view-toggle" role="group" aria-label="תצוגת משמרות"><button type="button" data-view="calendar" class="${viewMode==='calendar'?'active':''}" aria-label="תצוגת לוח" aria-pressed="${viewMode==='calendar'}">לוח</button><button type="button" data-view="list" class="${viewMode==='list'?'active':''}" aria-label="תצוגת רשימה" aria-pressed="${viewMode==='list'}">רשימה</button></div>
        </div>
      </div>
      <div class="shift-filters"><label class="search-field"><span class="sr-only">חיפוש משמרות</span><input id="shiftSearch" type="search" placeholder="חיפוש לפי תאריך או הערה" autocomplete="off"></label><label><span class="sr-only">סינון משמרות</span><select id="shiftFilter"><option value="all">כל הימים</option><option value="overtime">שעות נוספות</option><option value="sick">מחלה</option><option value="remote">מהבית</option><option value="notes">עם הערות</option></select></label><button type="button" id="clearShiftFilters" aria-label="ניקוי חיפוש וסינון">נקה</button></div>
      <div id="entriesContainer" class="scroll-area ${animateNext ? 'anim-list' : ''}">
        ${!showList ? '' : viewMode === 'calendar' ? buildCalendar(calc) : dates.length === 0 ? (shiftSearch||shiftFilter!=='all'?'<div class="empty-state"><strong>לא נמצאו משמרות</strong><span>נסה חיפוש אחר או נקה את הסינון.</span></div>':emptyStateHTML()) : buildList(dates, calc)}
      </div>
    </section>
    </div>

    <div class="tab-panel" data-panel="insights" ${activeTab!=='insights' ? 'hidden' : ''}>
      <div id="insightsBody" class="scroll-area"></div>
    </div>
  `;

  const editor = main.querySelector('#entryEditorOverlay');
  if(editor) document.getElementById('appRoot').appendChild(editor);
  document.querySelector('.bottom-nav')?.setAttribute('data-active', activeTab);
  document.querySelectorAll('[data-tab]').forEach(btn => {
    btn.onclick = () => switchTab(btn.dataset.tab);
    btn.classList.toggle('active',btn.dataset.tab===activeTab);
    btn.setAttribute('aria-current',btn.dataset.tab===activeTab?'page':'false');
  });

  $('#prevMonth').addEventListener('click', () => changeMonth(-1));
  $('#nextMonth').addEventListener('click', () => changeMonth(1));
  $('#entryForm').addEventListener('submit', onAddEntry);
  $('#entryType').addEventListener('change', updateEntryTypeUI);
  document.querySelectorAll('#entryTags [data-tag]').forEach(b => b.addEventListener('click', () => setEntryTag(b.dataset.tag === entryTagValue ? '' : b.dataset.tag)));
  setEntryTag(entryTagValue);
  $('#addEntryBtn').addEventListener('click', () => openEntryEditor());
  $('#entryEditorClose').addEventListener('click', closeEntryEditor);
  $('#entryEditorOverlay').addEventListener('click', ev => { if(ev.target.id === 'entryEditorOverlay') closeEntryEditor(); });
  wireSheetDrag();
  $('#savePayslipBtn').addEventListener('click', savePayslipComparison);
  $('#clearPayslipBtn').addEventListener('click', clearPayslipComparison);
  document.querySelectorAll('[data-view]').forEach(btn => {
    btn.addEventListener('click', () => {
      viewMode = btn.dataset.view;
      updateEntriesView(calc);
    });
  });
  const exportBtn = document.getElementById('exportExcelBtn');
  if(exportBtn) exportBtn.addEventListener('click', () => exportMonthToExcel(calc));
  const exportAllBtn = document.getElementById('exportAllBtn');
  if(exportAllBtn) exportAllBtn.addEventListener('click', () => exportAllHistoryToExcel());
  wireEntryInteractions();
  wireShiftWidget();
  wireEnhancements();
  updateShiftBusy();
  tickShiftTimer();
  main.classList.toggle('shifts-active', activeTab === 'shifts');
  main.classList.toggle('today-active', activeTab === 'today');
  document.getElementById('payslipDetails')?.addEventListener('toggle', ev => { payslipOpen = ev.target.open; });
  animateNetHero();
  if(activeTab === 'insights') renderInsights();
  animateNext = false;
  restoreTabScroll();
}

function animateNetHero(){
  const el = document.getElementById('netHero');
  if(!el) return;
  const to = Number(el.dataset.value), from = lastNetShown;
  lastNetShown = to;
  if(from === null || from === to || reducedMotion()) return;
  const t0 = performance.now(), dur = 600;
  const step = now => {
    if(!el.isConnected) return;
    const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
    el.textContent = fmtMoney(from + (to - from) * e);
    if(p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function setEntryTag(tag){
  entryTagValue = TAG_LABELS[tag] ? tag : '';
  document.querySelectorAll('#entryTags [data-tag]').forEach(b => { const on = b.dataset.tag === entryTagValue; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
}

let insightsRequestId = 0;
async function renderInsights(){
  const box = document.getElementById('insightsBody');
  if(!box) return;
  const requestId = ++insightsRequestId;
  const userId = currentUserId;
  const summarySettings = deepClone(settings);
  const hadContent = !!box.querySelector(".insight-card");
  if(!hadContent) box.innerHTML = '<p class="insights-empty" role="status">טוען סיכום…</p>';
  let all = {};
  try{ all = await getAllMonthsData(); }
  catch(e){
    console.error('insights failed', e);
    if(box.isConnected && requestId === insightsRequestId && userId === currentUserId){
      box.innerHTML = '<p class="insights-empty" role="status">לא ניתן לטעון את הסיכום. בדוק חיבור ונסה שוב.</p><button type="button" id="retryInsights">נסה שוב</button>';
      document.getElementById('retryInsights')?.addEventListener('click', renderInsights);
    }
    return;
  }
  if(!box.isConnected || requestId !== insightsRequestId || userId !== currentUserId) return;
  const nowKey = monthKey(new Date());
  const rows = Object.keys(all).filter(mk => Object.keys(all[mk]?.days || {}).length).sort().slice(-6).map(mk => {
    const md = { days:{}, ...(all[mk] || {}) };
    try{
      const c = AttendanceCalc.computeMonth(md, AttendanceCalc.settingsForMonth(md, summarySettings));
      const workedDays = Object.entries(md.days).filter(([d, e]) => e && e.type !== 'sick' && c.perDay[d].total > 0);
      return { mk, hours:c.rawTotal, worked:workedDays.length,
        workHours:workedDays.reduce((sum, [d]) => sum + c.perDay[d].total, 0), days:Object.fromEntries(workedDays) };
    }catch(e){ return null; }
  }).filter(Boolean);
  if(!rows.length){ box.innerHTML = '<div class="empty-state">עדיין אין נתונים לסיכום.</div>'; return; }
  const toMin = t => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
  const ins = [], outs = [];
  rows.forEach(r => Object.values(r.days).forEach(e => {
    if(!e || e.type === 'sick' || !e.in || !e.out) return;
    const a = toMin(e.in), b = toMin(e.out);
    if(Number.isFinite(a) && Number.isFinite(b)){ ins.push(a); outs.push(b < a ? b + 1440 : b); }
  }));
  const avg = list => list.length ? list.reduce((x, y) => x + y, 0) / list.length : null;
  const clock = m => { if(m === null) return '—'; const t = Math.round(m) % 1440; return `${String(Math.floor(t / 60)).padStart(2,'0')}:${String(t % 60).padStart(2,'0')}`; };
  const cur = rows.find(r => r.mk === nowKey);
  const max = Math.max(...rows.map(r => r.hours), 1);
  const days = rows.reduce((x, r) => x + r.worked, 0), hours = rows.reduce((x, r) => x + r.workHours, 0);
  box.innerHTML = `
    <section class="insight-card">
      <h2>שעות לפי חודש</h2>
      <div class="bars">${rows.map(r => `
        <div class="bar-col${r.mk === nowKey ? ' current' : ''}">
          <span class="bar-val mono">${fmtHours(r.hours)}</span>
          <div class="bar-track"><div class="bar-fill" style="height:${Math.max(4, r.hours / max * 100)}%"></div></div>
          <span class="bar-label">${HE_MONTHS[Number(r.mk.slice(5, 7)) - 1].slice(0, 3)} ${r.mk.slice(2, 4)}</span>
        </div>`).join('')}
      </div>
    </section>
    <section class="insight-grid">
      <div class="ledger-stat"><span class="stat-label">ימי עבודה החודש</span><span class="stat-value mono">${cur ? cur.worked : 0}</span></div>
      <div class="ledger-stat"><span class="stat-label">ממוצע שעות ליום</span><span class="stat-value mono">${days ? fmtHours(hours / days) : '—'}</span></div>
      <div class="ledger-stat"><span class="stat-label">כניסה ממוצעת</span><span class="stat-value mono">${clock(avg(ins))}</span></div>
      <div class="ledger-stat"><span class="stat-label">יציאה ממוצעת</span><span class="stat-value mono">${clock(avg(outs))}</span></div>
    </section>
    <p class="settings-note">מבוסס על ${rows.length} החודשים האחרונים עם נתונים.</p>`;
  if(!hadContent && activeTab === "insights" && tabScroller()?.scrollTop === 0) restoreTabScroll("insights");
}

// Home-screen shortcut / link: ?action=clockin | clockout. Never clocks automatically:
// it only points at the button, because the app confirms with a long press.
function handleLaunchAction(){
  let action = null;
  try{
    const url = new URL(location.href);
    action = url.searchParams.get('action');
    if(!action) return;
    url.searchParams.delete('action');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
  }catch(e){ return; }
  if(action !== 'clockin' && action !== 'clockout') return;
  if(activeTab !== 'today') switchTab('today');
  const btn = document.getElementById(action === 'clockin' ? 'clockInBtn' : 'clockOutBtn');
  if(!btn){ showToast(action === 'clockin' ? 'כבר יש משמרת פעילה' : 'אין משמרת פעילה'); return; }
  btn.classList.add('nudge');
  setTimeout(() => btn.classList.remove('nudge'), 3600);
  showToast('החזק לחיצה על הכפתור כדי לאשר');
}

function setBusyBar(on, dim = false){
  document.getElementById('topProgress')?.classList.toggle('on', !!on || monthChangeBusy);
  const main = document.getElementById('mainContent');
  main?.classList.toggle('month-loading', monthChangeBusy || (!!on && dim));
  if(main) main.inert = monthChangeBusy || (!!on && dim);
}

function emptyStateHTML(){
  return `<div class="empty-state">
    <svg class="empty-ill" viewBox="0 0 64 64" aria-hidden="true"><rect x="8" y="12" width="48" height="44" rx="8"/><path d="M8 26h48M20 6v10M44 6v10"/><circle cx="32" cy="42" r="7"/><path d="M32 38v4l3 2"/></svg>
    <strong>אין עדיין משמרות החודש</strong>
    <span>החתמה על כניסה תופיע כאן, או שאפשר להוסיף יום ידנית.</span>
    <button type="button" id="emptyAddBtn" class="empty-cta">הוספת יום</button>
  </div>`;
}

// Swipe a row toward the delete side (right, in RTL). Touch only; desktop keeps the ✕ button.
function wireSwipeRows(){
  document.querySelectorAll('.swipe-wrap').forEach(wrap => {
    const row = wrap.querySelector('.entry-row');
    if(!row) return;
    let sx = 0, sy = 0, dx = 0, active = false, locked = false, crossed = false;
    const set = x => { row.style.transform = x ? `translateX(${x}px)` : ''; wrap.style.setProperty('--sw', (x / 90).toFixed(2)); };
    row.addEventListener('click', ev => { if(row._swiped && !ev.target.closest('.entry-del')){ ev.stopImmediatePropagation(); ev.preventDefault(); } }, true);
    row.addEventListener('pointerdown', ev => {
      if(ev.pointerType === 'mouse' || ev.target.closest('.entry-del')) return;
      sx = ev.clientX; sy = ev.clientY; dx = 0; active = true; locked = false; crossed = false;
    });
    row.addEventListener('pointermove', ev => {
      if(!active) return;
      const mx = ev.clientX - sx, my = ev.clientY - sy;
      if(!locked){
        if(Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)){ active = false; return; }
        if(Math.abs(mx) > 10 && Math.abs(mx) > Math.abs(my)){ locked = true; row.setPointerCapture?.(ev.pointerId); row.style.transition = 'none'; }
        else return;
      }
      dx = Math.max(0, Math.min(140, mx));
      set(dx);
      if(!crossed && dx > 90){ crossed = true; softHaptic(); } else if(crossed && dx <= 90) crossed = false;
    });
    const end = ev => {
      if(!active) return;
      active = false;
      if(!locked) return;
      row._swiped = true; setTimeout(() => { row._swiped = false; }, 350);
      if(dx > 90 && ev.type !== 'pointercancel'){
        row.style.transition = 'transform .2s ease, opacity .2s ease';
        row.style.transform = 'translateX(110%)'; row.style.opacity = '0';
        row.querySelector('.entry-del')?.click();
      }else{
        row.style.transition = '';
        set(0);
      }
    };
    row.addEventListener('pointerup', end);
    row.addEventListener('pointercancel', end);
  });
}

// Drag the editor sheet down by its handle/title to dismiss it.
function wireSheetDrag(){
  const overlay = document.getElementById('entryEditorOverlay');
  const sheet = overlay?.querySelector('.entry-editor');
  if(!sheet) return;
  let startY = null, dy = 0;
  const down = ev => { if(entrySaving) return; if((ev.button !== undefined && ev.button !== 0) || ev.target.closest('button')) return; startY = ev.clientY; dy = 0; sheet.style.transition = 'none'; ev.currentTarget.setPointerCapture?.(ev.pointerId); };
  const move = ev => { if(startY === null) return; dy = Math.max(0, ev.clientY - startY); sheet.style.transform = `translateY(${dy}px)`; };
  const up = ev => {
    if(startY === null) return;
    startY = null;
    if(dy > 110 && ev.type !== 'pointercancel'){
      sheet.style.transition = 'transform .2s ease-in';
      sheet.style.transform = 'translateY(100%)';
      clearTimeout(closeEntryTimer);
      closeEntryTimer = setTimeout(() => { sheet.style.transform = ''; sheet.style.transition = ''; finishCloseEntryEditor(); }, 200);
    }else{
      sheet.style.transition = 'transform .25s cubic-bezier(.2,.82,.2,1)';
      sheet.style.transform = '';
    }
    dy = 0;
  };
  overlay.querySelectorAll('.sheet-handle, .entry-editor-head').forEach(el => {
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  });
}

// Pull down at the top of any screen to re-sync from the cloud.
function setupPullToRefresh(){
  const ptr = document.getElementById('ptr');
  if(!ptr || ptr.dataset.ready) return;
  ptr.dataset.ready = '1';
  let sy = null, pull = 0, busy = false;
  document.addEventListener('touchstart', ev => {
    sy = null; pull = 0;
    if(busy || !currentUserId || shiftActionBusy || monthChangeBusy || isUserEditing() || ev.touches.length !== 1 || window.scrollY > 0) return;
    if(document.body.classList.contains('settings-open') || document.getElementById('mainContent')?.classList.contains('editor-open')) return;
    if(!ev.target.closest('#appScroll') || ev.target.closest('input,select,textarea,.entry-editor-overlay,.settings-drawer')) return;
    const scroller = tabScroller();
    if(scroller && scroller.scrollTop > 0) return;
    sy = ev.touches[0].clientY; pull = 0;
  }, { passive:true });
  document.addEventListener('touchmove', ev => {
    if(sy === null) return;
    if(ev.touches.length !== 1){ sy = null; ptr.classList.remove('pulling', 'ready'); ptr.style.setProperty('--pull', 0); return; }
    const dy = ev.touches[0].clientY - sy;
    pull = dy > 0 ? Math.min(90, dy * 0.5) : 0;
    ptr.classList.add('pulling');
    ptr.style.setProperty('--pull', pull);
    ptr.classList.toggle('ready', pull >= 60);
  }, { passive:true });
  const end = async ev => {
    if(sy === null) return;
    sy = null;
    ptr.classList.remove('pulling');
    if(pull < 60 || ev.type === 'touchcancel'){ ptr.style.setProperty('--pull', 0); ptr.classList.remove('ready'); return; }
    busy = true; ptr.classList.add('loading'); ptr.style.setProperty('--pull', 52);
    softHaptic();
    let refreshed = false;
    try{ refreshed = await refreshFromCloud(); }catch(e){ console.error('pull refresh failed', e); }
    await new Promise(r => setTimeout(r, 400));
    ptr.classList.remove('loading', 'ready'); ptr.style.setProperty('--pull', 0);
    busy = false;
    if(currentUserId) showToast(refreshed ? 'הנתונים עודכנו' : 'הרענון נכשל. בדוק חיבור ונסה שוב.');
  };
  document.addEventListener('touchend', end);
  document.addEventListener('touchcancel', end);
}

function switchTab(tab){
  if((plannerOpen) && tab !== activeTab){showToast('שמור או בטל את התכנון לפני מעבר למסך אחר');return;}
  if(tab !== 'today' && tab !== 'shifts' && tab !== 'insights') return;
  saveTabScroll(); // remember the tab we are leaving
  const direction = TAB_ORDER.indexOf(tab) >= TAB_ORDER.indexOf(activeTab) ? 'fwd' : 'back';
  activeTab = tab;
  softHaptic();
  const main = $('#mainContent');
  main.classList.toggle('shifts-active', tab === 'shifts');
  main.classList.toggle('today-active', tab === 'today');
  document.querySelectorAll('[data-tab]').forEach(btn => {
    const selected = btn.dataset.tab === tab;
    btn.classList.toggle('active', selected);
    btn.setAttribute('aria-current', selected ? 'page' : 'false');
  });
  document.querySelectorAll('[data-panel]').forEach(panel => {
    panel.hidden = panel.dataset.panel !== tab;
  });
  if(tab === 'shifts' && shiftsListStale){ shiftsListStale = false; updateEntriesView(); }
  document.querySelector('.tab-bar')?.setAttribute('data-active', tab);
  const shown = document.querySelector(`[data-panel="${tab}"]`);
  if(shown && !reducedMotion()){ shown.dataset.dir = direction; shown.classList.remove('enter'); void shown.offsetWidth; shown.classList.add('enter'); }
  const list = document.getElementById('entriesContainer');
  if(list && tab === 'shifts'){ list.classList.remove('anim-list'); void list.offsetWidth; list.classList.add('anim-list'); }
  if(tab === 'insights') renderInsights();
  restoreTabScroll(tab);
}

function updateEntriesView(calc = computeMonth()){
  document.querySelectorAll('[data-view]').forEach(btn => {
    const active = btn.dataset.view === viewMode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  const container = document.getElementById('entriesContainer');
  if(!container) return;
  const dates = visibleDates(calc);
  container.classList.add('anim-list');
  container.innerHTML = viewMode === 'calendar' ? buildCalendar(calc) : dates.length === 0 ? (shiftSearch||shiftFilter!=='all'?'<div class="empty-state"><strong>לא נמצאו משמרות</strong><span>נסה חיפוש אחר או נקה את הסינון.</span></div>':emptyStateHTML()) : buildList(dates, calc);
  wireEntryInteractions();
}

function updateShiftBusy(){
  setBusyBar(shiftActionBusy);
  const widget=document.querySelector('.shift-widget');
  if(!widget) return;
  widget.setAttribute('aria-busy', String(shiftActionBusy));
  widget.querySelectorAll('button,input').forEach(button=>button.disabled=shiftActionBusy);
  document.querySelectorAll('#navClockSlot button').forEach(button=>button.disabled=shiftActionBusy);
  let status=widget.querySelector('.shift-save-status');
  if(!status){status=document.createElement('p');status.className='shift-save-status lp-hint';status.setAttribute('role','status');widget.append(status);}
  status.textContent=shiftActionBusy?'שומר את הפעולה…':'';
}

// Check-in, break and cancel actions only change the shift card (the monthly
// totals do not depend on the running shift), so swap just that card instead
// of rebuilding every screen.
function renderShiftWidget(){
  const old = document.querySelector('.shift-widget');
  const tpl = document.createElement('template');
  tpl.innerHTML = buildShiftWidget().trim();
  const next = tpl.content.firstElementChild;
  if(!old || !next || document.getElementById('appRoot').hidden){ render(); return; }
  // Idle has no top card; an open shift opens it (and closing removes it),
  // so crossing that boundary needs a full render, not a widget swap.
  if(old.classList.contains('idle') !== next.classList.contains('idle')){ render(); return; }
  next.classList.add('swap');
  old.replaceWith(next);
  wireShiftWidget();
  updateShiftBusy();
  tickShiftTimer();
}

function wireShiftWidget(){
  // The round clock button lives inside the nav bar itself (centre slot),
  // not floating above it: move the freshly rendered button into the bar
  // so it is drawn whole, in the same place idle/active/on-break, and is
  // reachable from every tab. Chips (earlier/break) stay in the widget.
  const slot = document.getElementById('navClockSlot');
  const roundBtn = document.querySelector('.shift-widget .shift-btn.round-primary');
  if(slot){ if(roundBtn) slot.replaceChildren(roundBtn); else slot.replaceChildren(); }
  const earlierToggle = document.getElementById('earlierEntryToggle');
  if(earlierToggle){
    const form = document.getElementById('earlierEntryForm');
    const input = document.getElementById('earlierEntryTime');
    function closeEarlier(){
      earlierEntryDraft=null;form.hidden=true;earlierToggle.setAttribute('aria-expanded','false');earlierToggle.focus();flushPendingRender();
    }
    earlierToggle.addEventListener('click',()=>{
      if(earlierEntryDraft){closeEarlier();return;}
      earlierEntryDraft={date:todayStr(),time:''};
      input.value='';form.hidden=false;earlierToggle.setAttribute('aria-expanded','true');input.focus();
    });
    input.addEventListener('input',()=>{if(earlierEntryDraft) earlierEntryDraft.time=input.value;});
    document.getElementById('earlierEntryCancel').addEventListener('click',closeEarlier);
    form.addEventListener('keydown',ev=>{if(ev.key==='Escape' && !shiftActionBusy){ev.preventDefault();closeEarlier();}});
    form.addEventListener('submit',async ev=>{
      ev.preventDefault();
      if(shiftActionBusy || !earlierEntryDraft || !form.reportValidity()) return;
      await clockIn({...earlierEntryDraft,time:input.value});
    });
  }

  const inBtn = document.getElementById('clockInBtn');
  const startBreakBtn = document.getElementById('startBreakBtn');
  const endBreakBtn = document.getElementById('endBreakBtn');
  const outBtn = document.getElementById('clockOutBtn');
  const resolveStaleBtn = document.getElementById('resolveStaleBtn');
  const discardStaleBtn = document.getElementById('discardStaleBtn');
  if(resolveStaleBtn) resolveStaleBtn.addEventListener('click', openStaleSessionEditor);
  if(discardStaleBtn) attachLongPress(discardStaleBtn, discardStaleSession);
  if(inBtn) attachLongPress(inBtn, clockIn, LONG_PRESS_MS, false); // success haptic in clockIn
  if(startBreakBtn) attachLongPress(startBreakBtn, startBreak);
  if(endBreakBtn) attachLongPress(endBreakBtn, endBreak);
  if(outBtn) attachLongPress(outBtn, clockOut, LONG_PRESS_MS, false); // success haptic in clockOut
}

// Deliberate but not tedious: long enough that a tap or double-tap can
// never clock in/out, short enough to feel responsive while the ring fills.
const LONG_PRESS_MS = 900;
function attachLongPress(el, callback, duration=LONG_PRESS_MS, completionHaptic=true){
  let timer = null;
  let lastPointerAt = -Infinity;
  const fill = el.querySelector('.lp-fill');
  const ring = el.querySelector('.lp-ring-progress');
  const RING_LEN = 301.6;

  function start(ev){
    if(el.disabled || shiftActionBusy || (ev.button !== undefined && ev.button !== 0)) return;
    lastPointerAt = Date.now();
    cancel();
    // Do not preventDefault a tap on the iOS switch overlay: that would
    // stop the switch toggling and kill the Taptic tick.
    if(!ev.target.closest?.('.haptic-switch')) ev.preventDefault();
    el.classList.add('pressing');
    if(fill){
      fill.style.transition = 'none';
      fill.style.width = '0%';
      // force reflow so the next transition actually animates from 0
      void fill.offsetWidth;
      fill.style.transition = `width ${duration}ms linear`;
      fill.style.width = '100%';
    }
    if(ring){
      ring.style.transition = 'none';
      ring.style.strokeDashoffset = RING_LEN;
      void ring.getBoundingClientRect();
      ring.style.transition = `stroke-dashoffset ${duration}ms linear`;
      ring.style.strokeDashoffset = '0';
    }
    timer = setTimeout(() => {
      el.classList.remove('pressing');
      if(completionHaptic) softHaptic();
      callback();
    }, duration);
  }

  function cancel(){
    clearTimeout(timer);
    el.classList.remove('pressing');
    if(fill){
      fill.style.transition = 'width .15s ease-out';
      fill.style.width = '0%';
    }
    if(ring){
      ring.style.transition = 'stroke-dashoffset .15s ease-out';
      ring.style.strokeDashoffset = RING_LEN;
    }
  }

  const endPointer = () => { lastPointerAt = Date.now(); cancel(); };
  el.addEventListener('pointerdown', start);
  el.addEventListener('pointerup', endPointer);
  el.addEventListener('pointerleave', endPointer);
  el.addEventListener('pointercancel', endPointer);
  // Keyboard and assistive activation have no pointer hold gesture, so a
  // click with detail 0 and no recent pointer activity still activates.
  // A tap/double-tap click always follows pointer events on this element
  // (and on iOS its detail can also be 0), so it must never activate:
  // only holding for the full duration does.
  el.addEventListener('click', ev => {
    if(ev.detail === 0 && Date.now() - lastPointerAt > 500 && !el.disabled && !shiftActionBusy) callback();
  });
  el.addEventListener('contextmenu', ev => ev.preventDefault());
}

function updateEntryTypeUI(){
  const isSick = $('#entryType').value === 'sick';
  $('#entryWorkFields').hidden = isSick;
  $('#sickDayNote').hidden = !isSick;
  const tags = $('#entryTags'); if(tags) tags.hidden = isSick;
}

let closeEntryTimer = null;
function closeEntryEditor(){
  if(entrySaving){showToast('ממתין לסיום השמירה');return;}
  const overlay = document.getElementById('entryEditorOverlay');
  if(!overlay || overlay.hidden || reducedMotion()) return finishCloseEntryEditor();
  overlay.classList.add('closing');
  clearTimeout(closeEntryTimer);
  closeEntryTimer = setTimeout(finishCloseEntryEditor, 220);
}

function finishCloseEntryEditor(){
  clearTimeout(closeEntryTimer);
  const overlay = document.getElementById('entryEditorOverlay');
  if(overlay){ overlay.hidden = true; overlay.classList.remove('closing'); }
  document.getElementById('mainContent')?.classList.remove('editor-open');
  editorResolvesSession = false;
  flushPendingRender();
}

function openEntryEditor(date = null, prefill = null){
  entryOriginalDate = date;
  entryEntrySnapshot = date ? deepClone(monthData.days[date] || null) : null;
  $('#entryEditorTitle').textContent = date ? 'עריכת יום עבודה' : 'הוספת יום עבודה';
  $('#duplicateEntryBtn').hidden = !date;
  $('#entryHistoryBtn').hidden = !date;
  $('#entryTemplateLabel').hidden = !!date || !!prefill;
  editorResolvesSession = !!(prefill && prefill.resolvesSession);
  $('#entryNote').value = ''; setEntryTag('');
  if(prefill){
    $('#entryDate').value = prefill.date;
    $('#entryType').value = 'work';
    $('#entryIn').value = prefill.in;
    $('#entryOut').value = prefill.out;
    $('#entryBreak').value = prefill.brk;
    updateEntryTypeUI();
  }else if(date){
    fillFormForDate(date);
  }else{
    $('#entryDate').value = todayStr();
    $('#entryType').value = 'work';
    $('#entryIn').value = '';
    $('#entryOut').value = '';
    $('#entryBreak').value = 0;
    updateEntryTypeUI();
  }
  $('#staleNote').hidden = !editorResolvesSession;
  const overlay = document.getElementById('entryEditorOverlay');
  if(overlay){ clearTimeout(closeEntryTimer); overlay.classList.remove('closing'); overlay.hidden = false; }
  document.getElementById('mainContent')?.classList.add('editor-open');
}

function fillFormForDate(date){
  const e = monthData.days[date];
  $('#entryDate').value = date;
  $('#entryType').value = e?.type === 'sick' ? 'sick' : 'work';
  updateEntryTypeUI();
  $('#entryIn').value = e?.type === 'sick' ? '' : (e?.in || '');
  $('#entryOut').value = e?.type === 'sick' ? '' : (e?.out || '');
  $('#entryBreak').value = e?.type === 'sick' ? 0 : (e?.brk || 0);
  $('#entryNote').value = e?.note || '';
  setEntryTag(e?.type === 'sick' ? '' : (e?.tag || ''));
}

function wireEntryInteractions(){
  wireSwipeRows();
  document.getElementById('emptyAddBtn')?.addEventListener('click', () => openEntryEditor());
  document.querySelectorAll('.entry-row').forEach(row => {
    row.addEventListener('keydown',ev=>{if(ev.target===row&&(ev.key==='Enter'||ev.key===' ')){ev.preventDefault();openEntryEditor(row.dataset.date);}});
    row.addEventListener('click', (ev) => {
      if(ev.target.closest('.entry-del')) return;
      openEntryEditor(row.dataset.date);
    });
  });
  document.querySelectorAll('.cal-cell[data-date]').forEach(cell => {
    cell.addEventListener('click', () => openEntryEditor(cell.dataset.date));
  });
  document.querySelectorAll('[data-del]').forEach(btn => {
    btn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const date = btn.dataset.del;
      const mk = date.slice(0, 7);
      let removed;
      const rowEl = btn.closest('.entry-row');
      rowEl?.classList.add('removing');
      try{
        await Promise.all([mutateMonth(mk, m => { removed = m.days[date]; delete m.days[date]; }), new Promise(r => setTimeout(r, 200))]);
      }catch(e){
        rowEl?.classList.remove('removing');
        if(rowEl){ rowEl.style.transform = ''; rowEl.style.opacity = ''; rowEl.style.transition = ''; }
        console.error('delete failed', e);
        showToast('המחיקה נכשלה. בדוק חיבור ונסה שוב.');
        return;
      }
      render();
      showToast('היום נמחק', { action: { label: 'ביטול', onClick: async () => {
        try{
          await mutateMonth(mk, m => {
            if(m.days[date]) throw new Error('A newer day entry already exists');
            if(removed) m.days[date] = removed;
          });
          render();
          showToast('המחיקה בוטלה');
        }catch(e){
          console.error('undo failed', e);
          showToast('לא ניתן היה לשחזר את היום');
        }
      } } });
    });
  });
}

function buildList(dates, calc){
  return dates.map((date, idx) => {
    const h = calc.perDay[date];
    const e = monthData.days[date];
    const day = date.split('-')[2];
    const weekday = new Date(date + 'T00:00:00').toLocaleDateString('he-IL', { weekday:'short' }).replace('יום ', '');
    const isSick = e.type === 'sick';
    const dayTime = isSick
      ? `מחלה · ${fmtHours(h.total)} שעות`
      : `${escapeHtml(e.in)}–${escapeHtml(e.out)}${e.brk>0?` · הפסקה ${escapeHtml(e.brk)} ד׳${h.excessBreakMin>0?` <span class="break-flag">(-${Math.round(h.excessBreakMin)} ד׳)</span>`:''}`:''}`;
    const fullDate = `${weekday} ${Number(date.slice(8,10))} ב${HE_MONTHS[Number(date.slice(5,7))-1] || ''} ${date.slice(0,4)}`;
    const rowLabel = isSick
      ? `עריכת יום ${fullDate}, מחלה, ${fmtHours(h.total)} שעות, ${fmtMoney(h.pay)}`
      : `עריכת יום ${fullDate}, ${e.in} עד ${e.out}, ${fmtHours(h.total)} שעות, ${fmtMoney(h.pay)}${e.tag && TAG_LABELS[e.tag] ? `, תגית ${TAG_LABELS[e.tag]}` : ''}${e.note ? `, הערה: ${e.note}` : ''}`;
    const chips = isSick
      ? `<span class="chip sick">מחלה · ${fmtHours(h.total)} ש׳</span>`
      : `${h.regular>0?`<span class="chip regular">${fmtHours(h.regular)}</span>`:''}${h.ot125>0?`<span class="chip ot125">${fmtHours(h.ot125)}</span>`:''}${h.ot150>0?`<span class="chip ot150">${fmtHours(h.ot150)}</span>`:''}`;
    return `<div class="swipe-wrap"><div class="swipe-bg" aria-hidden="true">${ICONS.trash}מחק</div><div class="entry-row ${isSick ? 'sick-entry-row' : ''}" data-date="${escapeHtml(date)}" tabindex="0" role="button" aria-label="${escapeHtml(rowLabel)}" style="--i:${Math.min(idx, 14)}">
      <div class="entry-row-top">
        <div class="entry-main">
          <div class="entry-date">${escapeHtml(weekday)} · ${escapeHtml(day)}.${String(currentDate.getMonth()+1).padStart(2,'0')}</div>
          <div class="entry-time">${dayTime}</div>${e.note ? `<div class="entry-note">${escapeHtml(e.note)}</div>` : ''}
        </div>
        <div class="entry-pay mono">${fmtMoney(h.pay)}</div>
        <button class="entry-del" data-del="${escapeHtml(date)}" aria-label="${escapeHtml(`מחיקת יום ${fullDate}`)}">✕</button>
      </div>
      <div class="entry-chips">${chips}${e.tag && TAG_LABELS[e.tag] ? `<span class="chip tag">${TAG_LABELS[e.tag]}</span>` : ''}</div>
    </div></div>`;
  }).join('');
}

function buildCalendar(calc){
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const firstWeekday = new Date(year, month, 1).getDay(); // 0=Sun
  const daysInMonth = new Date(year, month+1, 0).getDate();
  const todayString = todayStr();
  const weekdayLabels = ['א','ב','ג','ד','ה','ו','ש'];
  const monthRegularHours = Number(AttendanceCalc.settingsForMonth(monthData, settings).regularHours);
  const refHours = monthRegularHours > 0 ? monthRegularHours : 8;

  let cells = '';
  for(let i=0;i<firstWeekday;i++){
    cells += `<div class="cal-cell empty-cell"></div>`;
  }
  for(let d=1; d<=daysInMonth; d++){
    const date = `${year}-${String(month+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
    const e = monthData.days[date];
    const h = calc.perDay[date];
    const hasEntry = !!e;
    const isToday = date === todayString;
    let cls = 'cal-cell';
    if(hasEntry) cls += ' has-entry';
    if(hasEntry && !AttendanceRecords.matches(date,e,h,shiftSearch,shiftFilter)) cls += ' filtered-out';
    if(hasEntry && e.type === 'sick') cls += ' sick-day';
    if(isToday) cls += ' today';
    const cellDate = new Date(year, month, d);
    const cellWeekday = cellDate.toLocaleDateString('he-IL', { weekday:'long' });
    const cellLabel = `עריכת ${cellWeekday} ${d} ב${HE_MONTHS[month]} ${year}${isToday ? ', היום' : ''}` + (!hasEntry
      ? ', אין רישום'
      : e.type === 'sick'
        ? `, מחלה, ${fmtHours(h.total)} שעות`
        : `, ${e.in} עד ${e.out}, ${fmtHours(h.total)} שעות${e.tag && TAG_LABELS[e.tag] ? `, תגית ${TAG_LABELS[e.tag]}` : ''}${e.note ? ', יש הערה' : ''}`);
    cells += `<button type="button" class="${cls}" data-date="${date}" aria-label="${escapeHtml(cellLabel)}" style="--i:${d};--heat:${hasEntry ? (e.type === 'sick' ? 0.35 : Math.min(1, h.total / refHours)).toFixed(2) : 0}">
      <span class="cal-day-num">${d}</span>${hasEntry && (e.note || e.tag) ? '<span class="cal-note-dot"></span>' : ''}
      ${hasEntry && e.type === 'sick' ? '<span class="cal-sick-mark">מ</span>' : ''}
      ${hasEntry ? `
        <div class="cal-bar">
          ${h.regular>0?`<span style="flex:${h.regular};background:var(--teal)"></span>`:''}
          ${h.ot125>0?`<span style="flex:${h.ot125};background:var(--amber)"></span>`:''}
          ${h.ot150>0?`<span style="flex:${h.ot150};background:var(--rust)"></span>`:''}
        </div>
        <span class="cal-hours">${fmtHours(h.total)}</span>
      ` : ''}
    </button>`;
  }

  return `
    <div class="cal-weekdays">${weekdayLabels.map(l=>`<span>${l}</span>`).join('')}</div>
    <div class="cal-grid">${cells}</div>
  `;
}

function escapeHtml(str){
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

async function onAddEntry(ev){
  ev.preventDefault();
  if(entrySaving) return;
  const date = $('#entryDate').value;
  const type = $('#entryType').value || 'work';
  const inT = $('#entryIn').value;
  const outT = $('#entryOut').value;
  const brk = Number($('#entryBreak').value) || 0;
  if(!date){ showToast('נא לבחור תאריך'); return; }
  if(type === 'work'){
    if(!inT || !outT){ showToast('נא למלא שעת כניסה ויציאה'); return; }
    const mins = AttendanceCalc.shiftMinutes(inT, outT); // crossing midnight is allowed
    if(mins === null){ showToast('בדוק את השעות: משמרת יכולה להיות עד 16 שעות'); return; }
    if(brk < 0 || brk > mins){ showToast('משך ההפסקה לא הגיוני ביחס למשמרת'); return; }
  }
  if(type === 'sick' && !(Number(settings.sickDayHours) > 0)){ showToast('הגדר קודם את שעות התקן ליום מחלה בהגדרות'); return; }

  const submitBtn = ev.submitter || document.querySelector('#entryForm button[type="submit"]');
  if(submitBtn) submitBtn.disabled = true;
  entrySaving = true;
  const entry = type === 'sick' ? { type:'sick' } : { type:'work', in:inT, out:outT, brk };
  const note = ($('#entryNote').value || '').trim().slice(0, 80);
  if(note) entry.note = note;
  if(type === 'work' && entryTagValue) entry.tag = entryTagValue;
  try{
    // Moving an existing entry to a new date must remove the original record
    // in the same save, otherwise the shift is duplicated (and paid twice).
    const movingFrom = (entryOriginalDate && entryOriginalDate !== date && entryEntrySnapshot)
      ? entryOriginalDate : null;
    const changedElsewhere = () => Object.assign(new Error('Entry changed'),
      { userMessage:'הרישום השתנה במכשיר אחר. פתח אותו מחדש לפני שמירה.' });
    if(movingFrom && movingFrom.slice(0, 7) === date.slice(0, 7)){
      // Same month: add + delete in one atomic month write.
      await mutateMonth(date.slice(0, 7), m => {
        if(m.days[date]) throw Object.assign(new Error('Existing date'),{userMessage:'כבר קיים רישום לתאריך הזה. פתח אותו לעריכה.'});
        if(!AttendanceRecords.equal(m.days[movingFrom] || null, entryEntrySnapshot)) throw changedElsewhere();
        delete m.days[movingFrom];
        m.days[date] = entry;
      });
    }else{
      await mutateMonth(date.slice(0, 7), m => {
        const existing=m.days[date]||null;
        if(entryOriginalDate!==date && existing) throw Object.assign(new Error('Existing date'),{userMessage:'כבר קיים רישום לתאריך הזה. פתח אותו לעריכה.'});
        if(entryOriginalDate===date && !AttendanceRecords.equal(existing,entryEntrySnapshot)) throw changedElsewhere();
        m.days[date] = entry;
      });
      if(movingFrom){
        // Cross-month move: the new record is saved first so a failure here
        // can never lose the shift; roll it back if the original cannot go.
        try{
          await mutateMonth(movingFrom.slice(0, 7), m => {
            if(!AttendanceRecords.equal(m.days[movingFrom] || null, entryEntrySnapshot)) throw changedElsewhere();
            delete m.days[movingFrom];
          });
        }catch(moveError){
          await mutateMonth(date.slice(0, 7), m => {
            if(AttendanceRecords.equal(m.days[date] || null, entry)) delete m.days[date];
          }).catch(() => {});
          throw moveError;
        }
      }
    }
    if(editorResolvesSession && activeSession) await closeActiveSession(activeSession);
    editorResolvesSession = false;
    if(date.slice(0, 7) !== monthKey(currentDate)){
      // the entry belongs to another month than the one on screen — switch to it
      currentDate = new Date(date + 'T00:00:00');
      await loadMonth(currentDate);
    }
    render();
    showToast('היום נשמר');
    checkCapWarning();
  }catch(e){
    // the editor stays open with everything the user typed
    console.error('save entry failed', e);
    showToast(e.userMessage || 'השמירה נכשלה. בדוק חיבור ונסה שוב.');
  }finally{
    entrySaving = false;
    if(submitBtn) submitBtn.disabled = false;
  }
}

async function savePayslipComparison(){
  const parseAmount = selector => {
    const value = $(selector).value.trim();
    if(value === '') return null;
    const amount = Number(value);
    return Number.isFinite(amount) && amount >= 0 ? amount : NaN;
  };
  const gross = parseAmount('#actualPayslipGross');
  const net = parseAmount('#actualPayslipNet');
  if(Number.isNaN(gross) || Number.isNaN(net)){ showToast('הסכומים בתלוש חייבים להיות מספרים חיוביים'); return; }
  if(gross === null && net === null){ showToast('הזן לפחות סכום אחד מהתלוש'); return; }
  const next = { gross, net };
  const ok = await kvSet(`payslip:${monthKey(currentDate)}`, next);
  if(!ok){ showToast('שגיאה בשמירת ההשוואה'); return; }
  payslipActual = next;
  payslipDirty=false;payslipDraft=null;
  writeInitialCache(currentUserId);
  render();
  showToast('ההשוואה לתלוש נשמרה');
}

async function clearPayslipComparison(){
  const empty = { gross:null, net:null };
  const ok = await kvSet(`payslip:${monthKey(currentDate)}`, empty);
  if(!ok){ showToast('שגיאה בניקוי ההשוואה'); return; }
  payslipActual = empty;
  payslipDirty=false;payslipDraft=null;
  writeInitialCache(currentUserId);
  render();
  showToast('ההשוואה נוקתה');
}

let monthChangeBusy = false;
async function changeMonth(delta){
  if(payslipDirty){showToast('שמור או בטל את השינויים בהשוואה לתלוש לפני מעבר חודש');return;}
  if(monthChangeBusy || shiftActionBusy || plannerOpen) return;
  monthChangeBusy = true;
  const target = new Date(currentDate.getFullYear(), currentDate.getMonth()+delta, 1);
  const userId = currentUserId;
  softHaptic();
  setBusyBar(true, true);
  try{
    const mk = monthKey(target);
    const [saved, payslip] = await Promise.all([kvGetStrict(`attendance:${mk}`), kvGetStrict(`payslip:${mk}`)]);
    if(userId !== currentUserId) return;
    currentDate = target;
    monthData = saved || { days:{} };
    payslipActual = normalizePayslip(payslip);
    writeInitialCache(userId);
    animateNext = true;
    render();
  }catch(e){
    console.error('changeMonth failed', e);
    showToast('לא ניתן לטעון את החודש. בדוק חיבור.');
  }finally{
    monthChangeBusy = false;
    setBusyBar(false);
  }
}

// ---- settings drawer ----
let settingsDraft = null;
// settingsSaving is declared in state.js (read by enhancements.js).
function renderDeductionRows(){
  const wrap = $('#deductionsSettings');
  const draft = settingsDraft || settings;
  wrap.innerHTML = draft.deductions.map((d,i) => `
    <div class="deduction-row" data-idx="${i}">
      <input type="text" value="${escapeHtml(d.name)}" data-field="name" aria-label="${escapeHtml(`שם רכיב ניכוי ${i+1}`)}">
      <input type="number" value="${escapeHtml(d.percent)}" step="0.1" min="0" max="100" inputmode="decimal" data-field="percent" aria-label="${escapeHtml(`אחוז ניכוי: ${d.name}`)}">
      <button type="button" data-remove="${i}" aria-label="${escapeHtml(`הסרת רכיב ניכוי: ${d.name}`)}">✕</button>
    </div>
  `).join('');
  wrap.querySelectorAll('input[data-field]').forEach(input => input.addEventListener('input', () => {
    const item = draft.deductions[Number(input.closest('.deduction-row').dataset.idx)];
    item[input.dataset.field] = input.dataset.field === 'percent' ? Number(input.value) : input.value;
  }));
  wrap.querySelectorAll('[data-remove]').forEach(btn => {
    btn.addEventListener('click', () => {
      draft.deductions.splice(Number(btn.dataset.remove),1);
      renderDeductionRows();
    });
  });
}

function renderAdditionRows(){
  const wrap = $('#additionsSettings');
  const draft = settingsDraft || settings;
  wrap.innerHTML = draft.additions.map((a,i) => `
    <div class="deduction-row" data-idx="${i}">
      <input type="text" value="${escapeHtml(a.name)}" data-field="name" aria-label="${escapeHtml(`שם תוספת ${i+1}`)}">
      <input type="number" value="${escapeHtml(a.amount)}" step="1" min="0" inputmode="decimal" data-field="amount" aria-label="${escapeHtml(`סכום תוספת בשקלים: ${a.name}`)}">
      <button type="button" data-remove="${i}" aria-label="${escapeHtml(`הסרת תוספת: ${a.name}`)}">✕</button>
    </div>
  `).join('');
  wrap.querySelectorAll('input[data-field]').forEach(input => input.addEventListener('input', () => {
    const item = draft.additions[Number(input.closest('.deduction-row').dataset.idx)];
    item[input.dataset.field] = input.dataset.field === 'amount' ? Number(input.value) : input.value;
  }));
  wrap.querySelectorAll('[data-remove]').forEach(btn => {
    btn.addEventListener('click', () => {
      draft.additions.splice(Number(btn.dataset.remove),1);
      renderAdditionRows();
    });
  });
}

function updateThemeButtonsUI(){
  document.querySelectorAll('.theme-mode-btn').forEach(btn => {
    const active = btn.dataset.mode === settings.themeMode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  document.querySelectorAll('.accent-swatch').forEach(btn => {
    const active = btn.dataset.accent === settings.accentColor;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  document.querySelectorAll('.progress-style-btn').forEach(btn => {
    const active = btn.dataset.progressStyle === (settings.progressStyle || 'straight');
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

function openSettings(){
  document.querySelectorAll('#settingsDrawer .set-group').forEach(el=>el.open=false);
  settingsDraft = deepClone(settings);
  settingsDirty = false;
  plannerOpen = false;
  renderPlannerSettings();
  $('#setHoursFormat').value = settings.hoursFormat || 'decimal';
  $('#setRate').value = settings.hourlyRate;
  $('#setRegularHours').value = settings.regularHours;
  $('#setSickDayHours').value = settings.sickDayHours ?? 0;
  $('#setOt125Hours').value = settings.ot125Hours;
  $('#setMonthlyCap').value = settings.monthlyCap;
  $('#setFreeBreak').value = settings.freeBreakMinutes;
  $('#setCapWarnHours').value = settings.capWarnHours;
  $('#setAttendanceReminders').value = settings.attendanceRemindersEnabled ? 'on' : 'off';
  $('#setCheckOutReminderTime').value = settings.checkOutReminderTime || '16:00';
  $('#setCheckOutRepeatMinutes').value = settings.checkOutRepeatMinutes ?? 30;
  updateThemeButtonsUI();
  renderDeductionRows();
  renderAdditionRows();
  refreshPushStatusUI();
  refreshTelegramUI();
  const overlay = $('#drawerOverlay');
  overlay.classList.add('pre-open');
  overlay.hidden = false;
  requestAnimationFrame(() => {
    document.body.classList.add('settings-open');
    overlay.classList.remove('pre-open');
    $('#settingsDrawer').classList.add('open');
  });
}
function closeSettings(){
  settingsDraft = null;
  settingsDirty = false;
  plannerOpen = false;
  $('#settingsDrawer').classList.remove('open');
  document.body.classList.remove('settings-open');
  window.setTimeout(() => {
    if(!$('#settingsDrawer').classList.contains('open')) $('#drawerOverlay').hidden = true;
  }, 360);
  flushPendingRender();
}

document.querySelectorAll('.theme-mode-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    applySettingsOptimistically({ themeMode: btn.dataset.mode },
      () => showToast('המראה לא נשמר. בדוק חיבור ונסה שוב.'));
  });
});
document.querySelectorAll('.accent-swatch').forEach(btn => {
  btn.addEventListener('click', () => {
    applySettingsOptimistically({ accentColor: btn.dataset.accent },
      () => showToast('הצבע לא נשמר. בדוק חיבור ונסה שוב.'));
  });
});
document.querySelectorAll('.progress-style-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    applySettingsOptimistically({ progressStyle: btn.dataset.progressStyle },
      () => showToast('הסגנון לא נשמר. בדוק חיבור ונסה שוב.'));
  });
});
// Selects in settings apply the moment they change, like the buttons above.
$('#setHoursFormat').addEventListener('change', ev => {
  applySettingsOptimistically({ hoursFormat: ev.target.value === 'clock' ? 'clock' : 'decimal' },
    () => showToast('התצוגה לא נשמרה. בדוק חיבור ונסה שוב.'));
  renderUnlessEditing();
});
$('#setAttendanceReminders').addEventListener('change', ev => {
  applySettingsOptimistically({ attendanceRemindersEnabled: ev.target.value === 'on' },
    () => showToast('התזכורות לא נשמרו. בדוק חיבור ונסה שוב.'));
  refreshAttendanceReminderSchedule().catch(e => console.error(e));
});

$('#telegramConnectBtn').addEventListener('click', async () => {
  await createTelegramLinkCode();
});

$('#telegramCopyBtn').addEventListener('click', async () => {
  const command = $('#telegramLinkCommand').textContent || '';
  if(!command) return;
  try{
    await navigator.clipboard.writeText(command);
    showToast('פקודת החיבור הועתקה');
  }catch(e){
    showToast('לא ניתן להעתיק אוטומטית');
  }
});

$('#telegramDisconnectBtn').addEventListener('click', async () => {
  if(!confirm('לנתק את חשבון Telegram מנוכחות?')) return;
  await disconnectTelegram();
});

$('#pushToggleBtn').addEventListener('click', async () => {
  const sub = await getCurrentPushSubscription();
  if(sub){
    await unsubscribeFromPush();
  } else {
    await subscribeToPush();
  }
});

$('#settingsToggle').addEventListener('click', () => { softHaptic(); openSettings(); });
$('#navSettingsBtn')?.addEventListener('click', () => { softHaptic(); openSettings(); });
$('#settingsClose').addEventListener('click', closeSettings);
$('#drawerOverlay').addEventListener('click', closeSettings);
document.addEventListener('keydown', (ev) => {
  if(ev.key === 'Escape' && $('#settingsDrawer').classList.contains('open')) closeSettings();
});
$('#addDeduction').addEventListener('click', () => {
  settingsDirty=true;
  settingsDraft.deductions.push({ id: 'd'+Date.now(), name:'רכיב חדש', percent:0 });
  renderDeductionRows();
});
$('#addAddition').addEventListener('click', () => {
  settingsDirty=true;
  settingsDraft.additions.push({ id: 'a'+Date.now(), name:'תוספת חדשה', amount:0 });
  renderAdditionRows();
});
$('#saveSettings').addEventListener('click', () => {
  const num = id => Number($(id).value);
  const next = {
    hoursFormat: $('#setHoursFormat').value === 'clock' ? 'clock' : 'decimal',
    hourlyRate: num('#setRate'),
    regularHours: num('#setRegularHours'),
    sickDayHours: num('#setSickDayHours') || 0,
    ot125Hours: num('#setOt125Hours') || 0,
    monthlyCap: num('#setMonthlyCap'),
    freeBreakMinutes: num('#setFreeBreak') || 0,
    capWarnHours: num('#setCapWarnHours') || 0,
    checkOutRepeatMinutes: num('#setCheckOutRepeatMinutes') || 0
  };
  const deductions = [...document.querySelectorAll('#deductionsSettings .deduction-row')].map((row,i) => ({
    ...settingsDraft.deductions[i],
    name: row.querySelector('[data-field="name"]').value || 'רכיב',
    percent: Number(row.querySelector('[data-field="percent"]').value) || 0
  }));
  const additions = [...document.querySelectorAll('#additionsSettings .deduction-row')].map((row,i) => ({
    ...settingsDraft.additions[i],
    name: row.querySelector('[data-field="name"]').value || 'תוספת',
    amount: Number(row.querySelector('[data-field="amount"]').value) || 0
  }));

  // A zero cap or rate would silently zero out the whole salary estimate — refuse it.
  const problem =
    !(next.hourlyRate > 0) ? 'שכר שעתי חייב להיות גדול מאפס' :
    !(next.regularHours > 0 && next.regularHours <= 24) ? 'שעות ליום רגיל חייבות להיות בין 0 ל-24' :
    !(next.monthlyCap > 0) ? 'תקרת השעות החודשית חייבת להיות גדולה מאפס' :
    [next.sickDayHours, next.ot125Hours, next.freeBreakMinutes, next.capWarnHours, next.checkOutRepeatMinutes].some(v => !(v >= 0)) ? 'ערכים שליליים אינם מותרים' :
    deductions.some(d => d.percent < 0 || d.percent > 100) || deductions.reduce((s,d) => s + d.percent, 0) > 100 ? 'אחוזי הניכויים חייבים להיות בין 0 ל-100 וסכומם עד 100' :
    additions.some(a => a.amount < 0) ? 'סכום תוספת לא יכול להיות שלילי' : null;
  if(problem){ showToast(problem); return; }

  next.attendanceRemindersEnabled = $('#setAttendanceReminders').value === 'on';
  next.checkOutReminderTime = $('#setCheckOutReminderTime').value || '16:00';
  next.deductions = deductions;
  next.additions = additions;
  // Apply and close immediately; persistence continues in the background
  // (the sync indicator shows it) and a failure reverts with a toast.
  applySettingsOptimistically(next,
    () => showToast('ההגדרות לא נשמרו. בדוק חיבור ונסה שוב.'));
  refreshAttendanceReminderSchedule().catch(e => console.error(e));
  closeSettings();
  render();
  showToast('ההגדרות עודכנו');
});
$('#resetData').addEventListener('click', async () => {
  if(!confirm('למחוק את רישומי החודש המוצג? אפשר לשחזר רישומים מההיסטוריה.')) return;
  try{
    await mutateMonth(monthKey(currentDate), m => { m.days = {}; });
  }catch(e){
    console.error('reset failed', e);
    showToast('האיפוס נכשל. בדוק חיבור ונסה שוב.');
    return;
  }
  render();
  showToast('הנתונים אופסו');
});

// Viewport and keyboard geometry are owned by viewport.js.

// ---- auth + startup ----
let authMode = 'signin'; // 'signin' | 'signup' | 'recovery' (set a new password)
let appStarted = false;
let shiftTimerInterval = null;
let loaderVisible = true;

function showDataLoader(){
  const el = document.getElementById('initialSplash');
  if(!el) return;
  loaderVisible = true;
  el.classList.remove('leaving');
  el.setAttribute('aria-hidden', 'false');
}

function hideDataLoader(){
  const el = document.getElementById('initialSplash');
  if(!el || !loaderVisible) return;
  loaderVisible = false;
  el.classList.add('leaving');
  el.setAttribute('aria-hidden', 'true');
}

function revealApp(){
  $('#authScreen').style.display = 'none';
  const app = $('#appRoot');
  app.hidden = false;
}

function showAuthScreen(){
  $('#authScreen').style.display = 'flex';
  $('#appRoot').hidden = true;
  hideDataLoader();
}

function setAuthError(msg){
  const el = $('#authError');
  if(msg){ el.textContent = msg; el.hidden = false; } else { el.hidden = true; }
}
function setAuthInfo(msg){
  const el = $('#authInfo');
  if(msg){ el.textContent = msg; el.hidden = false; } else { el.hidden = true; }
}

function updateAuthModeUI(){
  const recovery = authMode === 'recovery';
  $('#authSub').textContent = recovery ? 'בחר סיסמה חדשה לחשבון שלך' : 'התחברות לחשבון האישי שלך';
  $('#authEmailLabel').hidden = recovery;
  // A hidden required email would block submit in recovery mode.
  $('#authEmail').required = !recovery;
  $('#authPasswordLabelText').textContent = recovery ? 'סיסמה חדשה' : 'סיסמה';
  $('#authSubmitBtn').textContent = recovery ? 'שמירת סיסמה חדשה' : (authMode === 'signin' ? 'התחברות' : 'הרשמה');
  $('#authToggleMode').hidden = recovery;
  $('#authToggleMode').textContent = authMode === 'signin' ? 'אין לך חשבון? הרשמה' : 'כבר יש לך חשבון? התחברות';
  $('#authForgotPassword').hidden = authMode !== 'signin';
  $('#authPassword').setAttribute('autocomplete', authMode === 'signin' ? 'current-password' : 'new-password');
  setAuthError(null);
  setAuthInfo(null);
}

function enterPasswordRecovery(){
  if(authMode === 'recovery') return;
  authMode = 'recovery';
  updateAuthModeUI();
  showAuthScreen();
  setAuthInfo('הקישור אומת. הזן סיסמה חדשה כדי להשלים את האיפוס.');
  // The recovery token should not linger in the address bar / history.
  try{ window.history.replaceState(null, '', window.location.pathname); }catch(e){ /* history unavailable */ }
  $('#authPassword').focus();
}

$('#authToggleMode').addEventListener('click', () => {
  authMode = authMode === 'signin' ? 'signup' : 'signin';
  updateAuthModeUI();
});

$('#authForgotPassword').addEventListener('click', async () => {
  setAuthError(null);
  setAuthInfo(null);
  const email = $('#authEmail').value.trim();
  if(!email){
    setAuthError('הזן את האימייל של החשבון ואז לחץ שוב על "שכחתי סיסמה".');
    $('#authEmail').focus();
    return;
  }
  const btn = $('#authForgotPassword');
  btn.disabled = true;
  try{
    // Back to this app (origin + path works for GitHub Pages subpaths too).
    // The exact URL must also be allow-listed in the Supabase dashboard
    // (Authentication -> URL Configuration -> Redirect URLs); if it is not,
    // Supabase falls back to the configured Site URL.
    const redirectTo = /^https?:$/.test(window.location.protocol)
      ? window.location.origin + window.location.pathname
      : undefined;
    const { error } = await supabaseClient.auth.resetPasswordForEmail(email, { redirectTo });
    if(error) throw error;
    // Deliberately identical whether or not the account exists.
    setAuthInfo('אם קיים חשבון עם האימייל הזה, נשלח אליו קישור לאיפוס סיסמה. בדוק את תיבת הדואר (גם בספאם).');
  }catch(e){
    console.error('resetPasswordForEmail error', e);
    setAuthError('לא הצלחנו לשלוח קישור כרגע. נסה שוב בעוד כמה דקות.');
  }finally{
    btn.disabled = false;
  }
});

$('#authForm').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  setAuthError(null);
  setAuthInfo(null);
  const email = $('#authEmail').value.trim();
  const password = $('#authPassword').value;
  const btn = $('#authSubmitBtn');
  btn.disabled = true;
  try{
    if(authMode === 'recovery'){
      const { error } = await supabaseClient.auth.updateUser({ password });
      if(error) throw error;
      authMode = 'signin';
      updateAuthModeUI();
      const { data: { session } } = await supabaseClient.auth.getSession();
      // PASSWORD_RECOVERY can arrive after the app already started on the
      // recovery session; startApp() would early-return, so just reveal it.
      if(session && appStarted && currentUserId === session.user.id) revealApp();
      else if(session) await startApp(session);
      else showAuthScreen();
      showToast('הסיסמה עודכנה');
    } else if(authMode === 'signin'){
      const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
      if(error) throw error;
    } else {
      const { data, error } = await supabaseClient.auth.signUp({ email, password });
      if(error) throw error;
      if(!data.session){
        setAuthInfo('נרשמת בהצלחה! בדוק את תיבת המייל שלך כדי לאשר את החשבון, ואז התחבר.');
        authMode = 'signin';
        updateAuthModeUI();
      }
    }
  }catch(e){
    if(authMode === 'recovery'){
      authMode = 'signin';
      updateAuthModeUI();
      setAuthError('לא הצלחנו לעדכן את הסיסמה. ייתכן שהקישור פג תוקף — בקש קישור חדש דרך "שכחתי סיסמה".');
    }else{
      setAuthError(e.message || 'שגיאה, נסה שוב');
    }
  }finally{
    btn.disabled = false;
  }
});

$('#signOutBtn').addEventListener('click', async () => {
  await supabaseClient.auth.signOut();
});

function startShiftTicker(){
  clearInterval(shiftTimerInterval);
  shiftTimerInterval = setInterval(tickShiftTimer, 30000);
  checkCapWarning();
}

function showReadyApp(){
  revealApp();
  setupPullToRefresh();
  animateNext = true;
  render();
  startShiftTicker();
  if(window.showReleaseNotesOnce) window.showReleaseNotesOnce();
}

async function startApp(session){
  const userId = session?.user?.id;
  if(!userId) return;
  if(appStarted && currentUserId === userId) return;

  appStarted = true;
  currentUserId = userId;
  registerServiceWorker(); // non-blocking

  // One startup path only:
  // 1) Cache exists -> render immediately, no loading animation, revalidate silently.
  // 2) No cache -> keep the one loader visible until Supabase returns.
  const hadCache = readInitialCache(userId);
  if(hadCache){
    showReadyApp();
    hideDataLoader();

    try{
      const before = dataFingerprint();
      if(!await loadInitialData(userId)) return;
      if(dataFingerprint() !== before) renderUnlessEditing();
      refreshAttendanceReminderSchedule();
      handleLaunchAction();
    }catch(e){
      console.error('background refresh failed', e);
    }
    return;
  }

  showDataLoader();
  try{
    if(!await loadInitialData(userId)) return;
    showReadyApp();
    refreshAttendanceReminderSchedule();
    handleLaunchAction();
  }catch(e){
    console.error('startApp error', e);
    if(userId !== currentUserId) return;
    settings = normalizeSettings(settings);
    showReadyApp();
    showToast('לא הצלחנו לטעון את הנתונים. נסה לרענן.');
  }finally{
    hideDataLoader();
  }
}

function resetSignedOutState(){
  lastNetShown = null;
  // the cached snapshot holds pay data: don't leave it behind on a shared device
  try{
    Object.keys(localStorage).filter(k => k.startsWith('nc_initial:')).forEach(k => localStorage.removeItem(k));
  }catch(e){ /* localStorage unavailable */ }
  currentUserId = null;
  for(const id of ['historyOverlay','reportReady']){const el=document.getElementById(id);if(el)el.hidden=true;}
  document.getElementById('historyBody')?.replaceChildren();
  for(const id of ['sharePdfBtn','downloadPdfBtn']){const el=document.getElementById(id);if(el)el.onclick=null;}
  settingsDirty=false;payslipDirty=false;payslipDraft=null;
  lastSavedAt=null;lastSaveState='idle';
  settingsDraft = null;
  settingsSaving = false;
  plannerOpen = false;
  document.body.classList.remove('settings-open');
  $('#settingsDrawer').classList.remove('open');
  $('#drawerOverlay').hidden = true;
  earlierEntryDraft = null;
  appStarted = false;
  updateAuthModeUI();
  settings = null;
  monthData = { days:{} };
  activeSession = null;
  clearInterval(shiftTimerInterval);
  shiftTimerInterval = null;
  showAuthScreen();
}

let foregroundRefreshPromise = null;
async function refreshFromCloud(){
  if(!appStarted || !currentUserId || shiftActionBusy || monthChangeBusy) return false;
  if(foregroundRefreshPromise) return foregroundRefreshPromise;
  const userId = currentUserId;
  foregroundRefreshPromise = (async () => {
    try{
      const before = dataFingerprint();
      if(!await loadInitialData(userId)) return false;
      if(dataFingerprint() !== before) renderUnlessEditing();
      return true;
    }catch(e){
      console.error('foreground refresh failed', e);
      return false;
    }finally{
      await cleanupRetiredReception();
      foregroundRefreshPromise = null;
    }
  })();
  return foregroundRefreshPromise;
}

document.addEventListener('visibilitychange', () => {
  if(document.visibilityState === 'visible' && appStarted){
    tickShiftTimer();
    void refreshFromCloud(); // picks up Telegram / other-device attendance changes
  }
});

async function bootstrap(){
  updateAuthModeUI();
  showDataLoader();

  supabaseClient.auth.onAuthStateChange((event, nextSession) => {
    if(event === 'PASSWORD_RECOVERY'){
      enterPasswordRecovery();
      return;
    }
    if(event === 'INITIAL_SESSION') return;
    if(!nextSession){
      if(authMode === 'recovery') authMode = 'signin';
      return resetSignedOutState();
    }
    // While a new password is being set, the recovery session must not
    // open the app behind the form.
    if(authMode === 'recovery') return;
    void startApp(nextSession);
  });

  const { data: { session }, error } = await supabaseClient.auth.getSession();
  if(error) console.error('getSession error', error);

  if(session && authReturnParams.isRecovery){
    enterPasswordRecovery();
  }else if(session){
    await startApp(session);
  }else{
    resetSignedOutState();
    if(authReturnParams.hasError){
      setAuthError('הקישור לא תקף או שפג תוקפו. בקש קישור חדש דרך "שכחתי סיסמה".');
      try{ window.history.replaceState(null, '', window.location.pathname); }catch(e){ /* history unavailable */ }
    }
  }
}

initEnhancements();
void bootstrap();
