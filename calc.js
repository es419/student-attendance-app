/*
 * Pure attendance / pay calculations. No DOM, no network, no globals besides the
 * exported API, so the same code runs in the browser and in `npm test`.
 *
 * Times are "HH:MM" strings in the user's local time. A shift that ends "earlier"
 * than it starts crosses midnight (22:00 -> 06:00 is 8h). Any shift longer than
 * MAX_SHIFT_MINUTES is treated as invalid / forgotten instead of being guessed.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.AttendanceCalc = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {
  const MAX_SHIFT_MINUTES = 16 * 60;

  function timeToMinutes(t) {
    const [h, m] = String(t).split(':').map(Number);
    return h * 60 + m;
  }

  // Minutes from start to end on a 24h clock; wraps past midnight. 0 when equal.
  function minutesBetween(start, end) {
    return (((timeToMinutes(end) - timeToMinutes(start)) % 1440) + 1440) % 1440;
  }

  // Length of a shift in minutes, or null when it is empty or unrealistically long.
  function shiftMinutes(inTime, outTime) {
    if (!inTime || !outTime) return null;
    const m = minutesBetween(inTime, outTime);
    return m > 0 && m <= MAX_SHIFT_MINUTES ? m : null;
  }

  function dayHours(entry, settings) {
    if (entry && entry.type === 'sick') {
      const total = Math.max(0, Number(settings.sickDayHours) || 0);
      return { total, regular: total, ot125: 0, ot150: 0, excessBreakMin: 0, type: 'sick' };
    }
    const span = entry ? shiftMinutes(entry.in, entry.out) : null;
    const rawSpan = span === null ? 0 : span;
    const brk = Number(entry && entry.brk) || 0;
    const excessBreakMin = Math.max(0, brk - settings.freeBreakMinutes);
    const mins = Math.max(0, rawSpan - excessBreakMin);
    const total = mins / 60;
    const regular = Math.min(total, settings.regularHours);
    let rest = Math.max(0, total - settings.regularHours);
    const ot125 = Math.min(rest, settings.ot125Hours);
    rest = Math.max(0, rest - settings.ot125Hours);
    const ot150 = rest;
    return { total, regular, ot125, ot150, excessBreakMin, type: 'work' };
  }

  // ---- per-month settings snapshot ----
  // A month record may carry `settingsSnapshot`: the pay-relevant settings that
  // were in effect when the record was first created, so later changes to the
  // hourly rate / deduction percents do not rewrite historical months. Only the
  // fields computeMonth/dayHours actually read are snapshotted; appearance,
  // reminders, cap-warning threshold and the work plan stay current-settings.
  const SETTINGS_SNAPSHOT_FIELDS = [
    'hourlyRate', 'regularHours', 'sickDayHours', 'ot125Hours',
    'monthlyCap', 'freeBreakMinutes', 'deductions', 'additions'
  ];

  const cloneSettingValue = (value) => Array.isArray(value)
    ? value.map(item => item && typeof item === 'object' ? { ...item } : item)
    : value;

  // The snapshot to store for `settings`, or null when there is nothing usable.
  // Fields that are absent stay absent (never invented here); readers fall back
  // to the current settings for them. The result is a copy: later edits to the
  // live settings object must not leak into a stored snapshot.
  function settingsSnapshot(settings) {
    if (!settings || typeof settings !== 'object') return null;
    const snapshot = {};
    for (const field of SETTINGS_SNAPSHOT_FIELDS) {
      if (settings[field] !== undefined) snapshot[field] = cloneSettingValue(settings[field]);
    }
    return Object.keys(snapshot).length ? snapshot : null;
  }

  // Attach a snapshot to a month record that does not have one yet. Callers
  // decide *when* this is allowed (only for a newly created record — see
  // mutateMonth in app.js and the bot's clock-out); this helper only guarantees
  // an existing snapshot is never overwritten. Returns true when it attached.
  function attachSettingsSnapshot(monthData, settings) {
    if (!monthData || typeof monthData !== 'object') return false;
    if (monthData.settingsSnapshot !== undefined) return false;
    const snapshot = settingsSnapshot(settings);
    if (!snapshot) return false;
    monthData.settingsSnapshot = snapshot;
    return true;
  }

  // Effective settings for one month: its snapshot when present, otherwise the
  // current settings (months created before snapshots existed keep behaving
  // exactly as before). A missing/corrupt snapshot field falls back to the
  // current value for that field only, so a partial snapshot can never crash
  // or silently zero a calculation.
  // A snapshot value is usable only inside the same bounds the settings
  // form enforces; anything else (string, NaN, negative, zero rate/cap)
  // falls back to the current value for that field instead of silently
  // zeroing or NaN-ing the month. Legitimate zeros stay zero.
  const SNAPSHOT_NUMBER_RULES = {
    hourlyRate: { exclusiveMin: true },
    regularHours: { exclusiveMin: true, max: 24 },
    sickDayHours: { max: 24 },
    ot125Hours: { max: 24 },
    monthlyCap: { exclusiveMin: true },
    freeBreakMinutes: {}
  };
  function usableSnapshotNumber(value, rule) {
    if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0 || (rule.exclusiveMin && n === 0)) return null;
    if (rule.max !== undefined && n > rule.max) return null;
    return n;
  }
  function usableSnapshotRows(value, amountField, amountMax) {
    if (!Array.isArray(value)) return null;
    const rows = [];
    for (const item of value) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const amount = usableSnapshotNumber(item[amountField], { max: amountMax });
      rows.push({ ...item, name: typeof item.name === 'string' ? item.name : '', [amountField]: amount === null ? 0 : amount });
    }
    return rows;
  }

  function settingsForMonth(monthData, currentSettings) {
    const snapshot = monthData && typeof monthData === 'object' ? monthData.settingsSnapshot : null;
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return currentSettings;
    const effective = { ...currentSettings };
    for (const [field, rule] of Object.entries(SNAPSHOT_NUMBER_RULES)) {
      if (snapshot[field] === undefined) continue;
      const n = usableSnapshotNumber(snapshot[field], rule);
      if (n !== null) effective[field] = n;
    }
    for (const [field, amountField, amountMax] of [['deductions', 'percent', 100], ['additions', 'amount', undefined]]) {
      if (snapshot[field] === undefined) continue;
      const rows = usableSnapshotRows(snapshot[field], amountField, amountMax);
      if (rows !== null) effective[field] = rows;
    }
    for (const field of ['deductions', 'additions']) {
      if (!Array.isArray(effective[field])) {
        effective[field] = Array.isArray(currentSettings?.[field]) ? cloneSettingValue(currentSettings[field]) : [];
      }
    }
    return effective;
  }

  function computeMonth(monthData, settings) {
    const md = monthData || { days: {} };
    const days = md.days || {};
    const dates = Object.keys(days).sort();
    let cumRaw = 0;
    let paidRegular = 0, paidOt125 = 0, paidOt150 = 0, unpaid = 0, rawTotal = 0;
    let excessBreakMinTotal = 0, sickHours = 0, sickDays = 0;
    const perDay = {};

    for (const date of dates) {
      const entry = days[date];
      const h = dayHours(entry, settings);
      if (entry && entry.type === 'sick') { sickHours += h.total; sickDays++; }
      perDay[date] = h;
      rawTotal += h.total;
      excessBreakMinTotal += h.excessBreakMin;

      let ratio = 1;
      if (cumRaw >= settings.monthlyCap) {
        ratio = 0;
      } else if (cumRaw + h.total > settings.monthlyCap) {
        ratio = h.total > 0 ? (settings.monthlyCap - cumRaw) / h.total : 0;
      }
      cumRaw += h.total;

      h.paidRegular = h.regular * ratio;
      h.paidOt125 = h.ot125 * ratio;
      h.paidOt150 = h.ot150 * ratio;
      h.pay = h.paidRegular * settings.hourlyRate
            + h.paidOt125 * settings.hourlyRate * 1.25
            + h.paidOt150 * settings.hourlyRate * 1.5;

      paidRegular += h.paidRegular;
      paidOt125 += h.paidOt125;
      paidOt150 += h.paidOt150;
      unpaid += h.total * (1 - ratio);
    }

    const hoursGross = paidRegular * settings.hourlyRate
                     + paidOt125 * settings.hourlyRate * 1.25
                     + paidOt150 * settings.hourlyRate * 1.5;
    const additionAmounts = settings.additions.map(a => ({ ...a, amount: Number(a.amount) || 0 }));
    const totalAdditions = additionAmounts.reduce((s, a) => s + a.amount, 0);
    const gross = hoursGross + totalAdditions; // additions are part of gross, deductions apply to all of it
    const deductionAmounts = settings.deductions.map(d => ({ ...d, amount: gross * (d.percent / 100) }));
    const totalDeductions = deductionAmounts.reduce((s, d) => s + d.amount, 0);
    const net = gross - totalDeductions;

    return {
      perDay, paidRegular, paidOt125, paidOt150, unpaid, rawTotal, hoursGross, gross,
      deductionAmounts, totalDeductions, additionAmounts, totalAdditions, net,
      excessBreakMinTotal, sickHours, sickDays, capExceeded: rawTotal > settings.monthlyCap
    };
  }

  // Backdated quick entry is deliberately limited to the same local calendar day.
  function earlierEntryError(date, time, nowMs) {
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return 'נא להזין שעה תקינה';
    const now = new Date(nowMs);
    const today = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
    if(date !== today) return 'התאריך השתנה. פתח מחדש את הזנת השעה';
    const elapsed = nowMs-new Date(`${date}T${time}:00`).getTime();
    if(elapsed<0) return 'שעת הכניסה לא יכולה להיות בעתיד';
    if(elapsed>MAX_SHIFT_MINUTES*60000) return 'עברו יותר מ־16 שעות. יש להזין את המשמרת ידנית';
    return null;
  }

  // ---- running shift helpers ----
  function sessionStartMs(session) {
    return new Date(`${session.date}T${session.checkIn}:00`).getTime();
  }

  function isStaleSession(session, nowMs) {
    if (!session) return false;
    return nowMs - sessionStartMs(session) > MAX_SHIFT_MINUTES * 60000;
  }

  // Total break minutes of a session; an open break counts until `openBreakEnd` (if given).
  function sessionBreakMinutes(session, openBreakEnd) {
    return (session.breaks || []).reduce((sum, b) => {
      const end = b.end || openBreakEnd;
      return end ? sum + minutesBetween(b.start, end) : sum;
    }, 0);
  }

  // Worked minutes so far, excluding finished breaks.
  function netElapsedMinutes(session, nowMs) {
    const gross = Math.max(0, Math.floor((nowMs - sessionStartMs(session)) / 60000));
    return Math.max(0, gross - sessionBreakMinutes(session));
  }

  return {
    earlierEntryError, MAX_SHIFT_MINUTES, timeToMinutes, minutesBetween, shiftMinutes, dayHours, computeMonth,
    isStaleSession, sessionBreakMinutes, netElapsedMinutes,
    SETTINGS_SNAPSHOT_FIELDS, settingsSnapshot, attachSettingsSnapshot, settingsForMonth
  };
});
