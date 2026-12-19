// One viewport contract for the app shell. Never expand it using screen height,
// 100lvh or a guessed iPhone model. All dimensions are CSS pixels.
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else {root.AttendanceViewport=api;api.install(root);}
})(typeof window!=='undefined'?window:globalThis,function(){
  const positive=n=>Number.isFinite(n)&&n>0;
  function geometry({fixedHeight,visualHeight,visualTop=0,scale=1,typing=false,innerHeight=fixedHeight,safeBottom=0,screenHeight=0,standaloneIOS=false,baselineHeight=0}){
    const height=positive(fixedHeight)?fixedHeight:positive(innerHeight)?innerHeight:0;
    const unzoomed=Math.abs(scale-1)<0.03;
    const visible=unzoomed&&positive(visualHeight);
    const top=visible?Math.max(0,Math.min(visualTop,height)):0;
    const visualEnd=visible?Math.min(height,top+visualHeight):height;
    const bottom=Math.max(0,height-visualEnd);
    const keyboard=typing&&visible&&Math.max(height,innerHeight,baselineHeight)-visualHeight>120;
    // In a home-screen app the OS can already reserve the bottom inset.
    // Screen size is ONLY used to avoid charging that inset twice, never
    // to size or extend the shell beyond the browser's actual fixed box.
    const excluded=standaloneIOS&&unzoomed&&positive(screenHeight)&&screenHeight>=height
      ?Math.max(0,screenHeight-height):0;
    const safe=Math.max(0,safeBottom-bottom-Math.min(safeBottom,excluded));
    return {top:Math.round(top),bottom:Math.round(bottom),keyboard,navBottom:Math.max(8,Math.ceil(safe))};
  }
  function install(win){
    const doc=win.document,root=doc.documentElement,probe=doc.getElementById('viewportProbe');
    if(!probe)return;
    const vv=win.visualViewport;
    const ios=win.CSS?.supports?.('-webkit-touch-callout','none')===true;
    const standaloneIOS=ios&&(win.navigator.standalone===true||win.matchMedia('(display-mode: standalone)').matches);
    let latest={},scheduled=false,baselineHeight=0;
    function sync(){
      scheduled=false;
      const fixed=probe.getBoundingClientRect(),style=win.getComputedStyle(probe);
      if(!positive(fixed.height))return;
      const typing=/^(INPUT|TEXTAREA|SELECT)$/.test(doc.activeElement?.tagName||'');
      if(!typing&&Math.abs((vv?.scale||1)-1)<0.03)baselineHeight=Math.max(fixed.height,vv?.height||0);
      const metrics={fixedHeight:fixed.height,visualHeight:vv?.height,visualTop:vv?.offsetTop||0,scale:vv?.scale||1,
        typing,baselineHeight,innerHeight:win.innerHeight,
        safeBottom:parseFloat(style.paddingBottom)||0,screenHeight:win.screen?.height,standaloneIOS};
      const next=geometry(metrics);latest={...metrics,...next};
      for(const [key,value] of [['--viewport-top',next.top],['--viewport-bottom',next.bottom],['--nav-bottom',next.navBottom]])
        if(root.style.getPropertyValue(key)!==value+'px')root.style.setProperty(key,value+'px');
      root.classList.toggle('keyboard-open',next.keyboard);
    }
    function schedule(){if(!scheduled){scheduled=true;win.requestAnimationFrame(sync);}}
    sync();
    win.addEventListener('resize',schedule);win.addEventListener('orientationchange',()=>{baselineHeight=0;schedule();});
    win.addEventListener('pageshow',schedule);vv?.addEventListener('resize',schedule);vv?.addEventListener('scroll',schedule);
    doc.addEventListener('visibilitychange',()=>{if(!doc.hidden)schedule();});
    doc.addEventListener('focusin',schedule);doc.addEventListener('focusout',schedule);
    // Opt-in diagnostic strictly limited to layout dimensions; no attendance,
    // salary amounts, credentials, or any user records.
    function diagnostics(){
      sync();
      function rect(selector){const el=doc.querySelector(selector);if(!el)return null;const r=el.getBoundingClientRect();return {top:Math.round(r.top),bottom:Math.round(r.bottom),height:Math.round(r.height),width:Math.round(r.width)};}
      const nav=doc.querySelector('.bottom-nav'),app=doc.getElementById('appRoot');
      return {build:win.AttendanceRelease?.build,viewport:latest,app:rect('#appRoot'),nav:rect('.bottom-nav'),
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
  return {geometry,install};
});
