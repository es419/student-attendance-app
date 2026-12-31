/* polish.js — quiet motion helpers. Purely presentational:
   it never reads or writes attendance data, and every effect is
   skipped when the user prefers reduced motion. */
(function () {
  'use strict';
  var reduced = window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---- skeleton bars on the loading splash ---- */
  function addSplashSkeleton() {
    var inner = document.querySelector('.splash-inner');
    if (!inner || inner.querySelector('.polish-skeleton')) return;
    var box = document.createElement('div');
    box.className = 'polish-skeleton';
    box.setAttribute('aria-hidden', 'true');
    box.innerHTML = '<span></span><span></span><span></span>';
    inner.appendChild(box);
  }

  /* ---- skeleton state for the insights loading line ---- */
  function markInsightsLoading(root) {
    var nodes = (root || document).querySelectorAll('.insights-empty');
    nodes.forEach(function (el) {
      var loading = /טוען/.test(el.textContent || '');
      el.classList.toggle('polish-loading', loading);
    });
  }

  /* ---- rolling numbers for the stat tiles ----
     The net hero already rolls in app.js; this covers the hour tiles.
     Values are keyed by their label so a re-render animates from the
     number that was on screen, not from zero. */
  var lastStatValues = {};
  function parseNumber(text) {
    if (!text || text.indexOf(':') !== -1) return null; // clock times stay put
    var m = String(text).replace(/[^\d.\-]/g, '');
    if (!m || m === '-' || m === '.') return null;
    var n = Number(m);
    return Number.isFinite(n) ? n : null;
  }
  function decimalsOf(text) {
    var m = String(text).match(/\.(\d+)/);
    return m ? m[1].length : 0;
  }
  function rollStats() {
    if (reduced) return;
    document.querySelectorAll('.ledger-stat .stat-value').forEach(function (el) {
      var labelEl = el.parentElement &&
        el.parentElement.querySelector('.stat-label');
      var key = labelEl ? labelEl.textContent.trim() : '';
      if (!key) return;
      var to = parseNumber(el.textContent);
      if (to === null) { delete lastStatValues[key]; return; }
      var from = lastStatValues[key];
      lastStatValues[key] = to;
      if (from === undefined || from === to) return;
      var dec = decimalsOf(el.textContent);
      var suffix = (el.textContent.match(/[^\d.\-\s]+$/) || [''])[0];
      var t0 = performance.now(), dur = 550;
      var step = function (now) {
        if (!el.isConnected) return;
        var p = Math.min(1, (now - t0) / dur);
        var e = 1 - Math.pow(1 - p, 3);
        el.textContent = (from + (to - from) * e).toFixed(dec) + suffix;
        if (p < 1) requestAnimationFrame(step);
        else el.textContent = to.toFixed(dec) + suffix;
      };
      requestAnimationFrame(step);
    });
  }

  /* ---- success check after clock-in / save toasts ---- */
  var checkEl = null, checkTimer = null;
  function showCheck() {
    if (reduced) return;
    if (!checkEl) {
      checkEl = document.createElement('div');
      checkEl.className = 'polish-check';
      checkEl.setAttribute('aria-hidden', 'true');
      checkEl.innerHTML =
        '<div class="polish-check-badge">' +
        '<svg viewBox="0 0 24 24"><path class="polish-check-path" d="M4.5 12.5 9.5 17.5 19.5 6.5"/></svg>' +
        '</div>';
      document.body.appendChild(checkEl);
    }
    checkEl.classList.remove('show');
    void checkEl.offsetWidth; // restart the animation
    checkEl.classList.add('show');
    clearTimeout(checkTimer);
    checkTimer = setTimeout(function () {
      checkEl.classList.remove('show');
    }, 1200);
  }
  var SUCCESS = /(המשמרת התחילה|המשמרת הסתיימה ונשמרה|היום נשמר|חזרת מהפסקה)/;
  function watchToast() {
    var toast = document.getElementById('toast');
    if (!toast || !window.MutationObserver) return;
    var last = '';
    new MutationObserver(function () {
      var text = (toast.textContent || '').trim();
      if (text && text !== last && SUCCESS.test(text)) showCheck();
      last = text;
    }).observe(toast, { childList: true, characterData: true, subtree: true });
  }

  /* ---- react to re-renders ---- */
  function onDomChange() {
    markInsightsLoading(document);
    rollStats();
  }
  function init() {
    addSplashSkeleton();
    watchToast();
    onDomChange();
    var main = document.getElementById('mainContent');
    if (main && window.MutationObserver) {
      var queued = false;
      new MutationObserver(function () {
        if (queued) return;
        queued = true;
        requestAnimationFrame(function () { queued = false; onDomChange(); });
      }).observe(main, { childList: true });
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
