// Push notifications and attendance reminders, extracted verbatim from
// app.js (stage 5a). Classic script sharing the global scope, loaded
// immediately before app.js: it only declares functions and swRegistration
// at load time; everything it calls from app.js (showToast, supabaseClient,
// settings, activeSession, ...) is resolved at call time, after app.js
// has loaded. Names and signatures are unchanged.
const VAPID_PUBLIC_KEY = 'BAevMi3SdJM6bns7zX37-eFKmfHK_e7zdq4v4uEth0s-xi56IDqntJjZYky4bRJKTxvcv4A8m_R1Fs-oRV_MYxc';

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
