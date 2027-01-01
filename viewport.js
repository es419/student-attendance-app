// One viewport contract for the app shell. Never expand it using screen height,
// 100lvh or a guessed iPhone model. All dimensions are CSS pixels.
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else {root.AttendanceViewport=api;api.install(root);}
})(typeof window!=='undefined'?window:globalThis,function(){
  const positive=n=>Number.isFinite(n)&&n>0;
  // WebKit 313800: old installed icons can expose a viewport shortened by the
  // status-bar height *and* still report the same top inset inside the page.
  // A native status bar normally leaves safeTop=0; its missing height is ABOVE
  // the document and must never be subtracted from the bottom safe area.
  function legacyStatusBarGap({fixedHeight=0,screenHeight=0,safeTop=0,standaloneIOS=false,scale=1}){
    return standaloneIOS&&Math.abs(scale-1)<0.03&&positive(fixedHeight)&&positive(screenHeight)
      &&safeTop>20&&Math.abs(screenHeight-fixedHeight-safeTop)<=3;
  }
  function geometry({fixedHeight,visualHeight,visualTop=0,scale=1,typing=false,innerHeight=fixedHeight,safeBottom=0,safeTop=0,screenHeight=0,standaloneIOS=false,baselineHeight=0}){
    const height=positive(fixedHeight)?fixedHeight:positive(innerHeight)?innerHeight:0;
    const unzoomed=Math.abs(scale-1)<0.03;
    const visible=unzoomed&&positive(visualHeight);
    const keyboard=typing&&visible&&Math.max(height,innerHeight,baselineHeight)-visualHeight>120;
    // Only a real keyboard may shrink the app frame. Every other visual-
    // viewport difference (Safari toolbar showing/hiding, visual panning,
    // rubber-banding, a stale offsetTop while resuming) is already handled
    // by the fixed layout viewport; mirroring it into --viewport-top/bottom
    // moved the whole frame, so the bottom bar visibly jumped on resume and
    // whenever the toolbar state changed between leaving and returning.
    const top=keyboard?Math.max(0,Math.min(visualTop,height)):0;
    const visualEnd=visible?Math.min(height,top+visualHeight):height;
    const bottom=keyboard?Math.max(0,height-visualEnd):0;
    // Keep the old letterboxed icon usable while the user reinstalls. No
    // normal/native status-bar height is counted as bottom clearance. The
    // safe inset is stable per device/orientation and is never reduced by a
    // transient visual-viewport gap, so the bar cannot flip between the
    // full inset and a small fallback.
    const excluded=legacyStatusBarGap({fixedHeight:height,screenHeight,safeTop,standaloneIOS,scale})
      ?Math.max(0,screenHeight-height):0;
    const safe=Math.max(0,safeBottom-Math.min(safeBottom,excluded));
    return {top:Math.round(top),bottom:Math.round(bottom),keyboard,navSafeBottom:Math.ceil(safe)};
  }
  function install(win){
    const doc=win.document,root=doc.documentElement,probe=doc.getElementById('viewportProbe');
    if(!probe)return;
    const vv=win.visualViewport;
    const ios=win.CSS?.supports?.('-webkit-touch-callout','none')===true;
    const standaloneIOS=ios&&(win.navigator.standalone===true||win.matchMedia('(display-mode: standalone)').matches);
    let latest={},frame=0,baselineHeight=0;
    function sync(){
      frame=0;
      const fixed=probe.getBoundingClientRect(),style=win.getComputedStyle(probe);
      if(!positive(fixed.height))return;
      const typing=/^(INPUT|TEXTAREA|SELECT)$/.test(doc.activeElement?.tagName||'');
      if(!typing&&Math.abs((vv?.scale||1)-1)<0.03)baselineHeight=Math.max(fixed.height,vv?.height||0);
      const metrics={fixedHeight:fixed.height,visualHeight:vv?.height,visualTop:vv?.offsetTop||0,scale:vv?.scale||1,
        typing,baselineHeight,innerHeight:win.innerHeight,
        safeBottom:parseFloat(style.paddingBottom)||0,safeTop:parseFloat(style.paddingTop)||0,screenHeight:win.screen?.height,standaloneIOS};
      const next=geometry(metrics);latest={...metrics,...next,legacyStatusBarGap:legacyStatusBarGap(metrics)};
      const hint=doc.getElementById('layoutInstallHint');if(hint)hint.hidden=!latest.legacyStatusBarGap;
      for(const [key,value] of [['--viewport-top',next.top],['--viewport-bottom',next.bottom],['--nav-safe-bottom',next.navSafeBottom]])
        if(root.style.getPropertyValue(key)!==value+'px')root.style.setProperty(key,value+'px');
      root.classList.toggle('keyboard-open',next.keyboard);
    }
    function schedule(){if(!frame)frame=win.requestAnimationFrame(sync);}
    // Resume must be correct on the first painted frame, not one rAF later:
    // a pending frame can be frozen while backgrounded, and the stale inline
    // values would paint first and then jump. Sync synchronously instead.
    function syncNow(){if(frame){win.cancelAnimationFrame(frame);frame=0;}sync();}
    // Leaving the app: drop every transient keyboard/pan offset so the
    // snapshot and the first resume frame show the bar in its stable place.
    // --nav-safe-bottom is stable per device/orientation and stays.
    function resetTransient(){
      if(frame){win.cancelAnimationFrame(frame);frame=0;}
      for(const key of ['--viewport-top','--viewport-bottom'])
        if(root.style.getPropertyValue(key)!=='0px')root.style.setProperty(key,'0px');
      root.classList.remove('keyboard-open');
    }
    sync();
    win.addEventListener('resize',schedule);win.addEventListener('orientationchange',()=>{baselineHeight=0;schedule();});
    win.addEventListener('pageshow',syncNow);win.addEventListener('pagehide',resetTransient);
    vv?.addEventListener('resize',schedule);vv?.addEventListener('scroll',schedule);
    doc.addEventListener('visibilitychange',()=>{if(doc.hidden)resetTransient();else syncNow();});
    doc.addEventListener('focusin',schedule);doc.addEventListener('focusout',schedule);
    // Opt-in diagnostic strictly limited to layout dimensions; no attendance,
    // salary amounts, credentials, or any user records.
    function diagnostics(){
      sync();
      function rect(selector){const el=doc.querySelector(selector);if(!el)return null;const r=el.getBoundingClientRect();return {top:Math.round(r.top),bottom:Math.round(r.bottom),height:Math.round(r.height),width:Math.round(r.width)};}
      const nav=doc.querySelector('.bottom-nav'),app=doc.getElementById('appRoot');
      return {build:win.AttendanceRelease?.build,statusBarMeta:doc.querySelector('meta[name=apple-mobile-web-app-status-bar-style]')?.content||'native default (HTML)',viewport:latest,app:rect('#appRoot'),scroll:rect('#appScroll'),header:rect('.topbar'),nav:rect('.bottom-nav'),
        appOverflow:app?win.getComputedStyle(app).overflow:null,navPosition:nav?win.getComputedStyle(nav).position:null,
        navFullyVisible:nav?(()=>{const r=nav.getBoundingClientRect();const x=r.left+r.width/2;return [r.top+2,r.bottom-2].every(y=>{const e=doc.elementFromPoint(x,y);return e&&nav.contains(e);});})():false};
    }
    // Measure when requested; diagnostics are never sent anywhere.
    doc.getElementById('layoutDiagnosticBtn')?.addEventListener('click',()=>{
      const output=doc.getElementById('layoutDiagnosticOutput');
      const drawer=doc.getElementById('settingsDrawer');
      // The settings layer covers the nav; report its geometry without
      // pretending hit testing is valid under the open modal.
      const data=diagnostics();if(drawer?.classList.contains('open'))data.navFullyVisible='settings overlay open';
      output.hidden=false;output.textContent=JSON.stringify(data,null,2);
    });
    return {sync,diagnostics};
  }
  return {geometry,legacyStatusBarGap,install};
});
