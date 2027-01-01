const {test}=require('node:test');
const assert=require('node:assert/strict');
const {geometry,legacyStatusBarGap}=require('../viewport.js');
const base={fixedHeight:844,visualHeight:844,innerHeight:844,screenHeight:844};
test('full-screen iOS retains safe area once, not twice',()=>{
  assert.deepEqual(geometry({...base,safeBottom:34,standaloneIOS:true}),{top:0,bottom:0,keyboard:false,navSafeBottom:34});
});
test('shortened iOS fixed viewport never expands to the full screen',()=>{
  assert.deepEqual(geometry({...base,fixedHeight:784,visualHeight:784,innerHeight:784,safeBottom:34,safeTop:60,standaloneIOS:true}),{top:0,bottom:0,keyboard:false,navSafeBottom:0});
});
test('Safari toolbar gap never moves the frame or shrinks the safe inset',()=>{
  // Toolbar showing/hiding (or a stale visual viewport on resume) must not
  // shrink .app or flip the bar between the full inset and a fallback:
  // that mirroring was the visible jump when leaving/returning to the app.
  assert.deepEqual(geometry({...base,visualHeight:784,safeBottom:34,standaloneIOS:true}),{top:0,bottom:0,keyboard:false,navSafeBottom:34});
});
test('stale visual offsetTop on resume is ignored without a keyboard',()=>{
  assert.deepEqual(geometry({...base,visualHeight:760,visualTop:84,safeBottom:34}),{top:0,bottom:0,keyboard:false,navSafeBottom:34});
  assert.deepEqual(geometry({...base,visualHeight:800,visualTop:44,typing:true,safeBottom:34}),{top:0,bottom:0,keyboard:false,navSafeBottom:34});
});
test('keyboard overlay and viewport panning use the same measured bounds',()=>{
  assert.deepEqual(geometry({...base,visualHeight:420,visualTop:50,typing:true,safeBottom:34}),{top:50,bottom:374,keyboard:true,navSafeBottom:34});
});
test('keyboard detected when the browser resizes both fixed and visual viewport',()=>{
  assert.equal(geometry({...base,fixedHeight:420,innerHeight:420,visualHeight:420,typing:true,baselineHeight:844}).keyboard,true);
});
test('pinch zoom is not mistaken for keyboard or smaller layout viewport',()=>{
  assert.deepEqual(geometry({...base,visualHeight:422,visualTop:30,scale:2,typing:true,safeBottom:34}),{top:0,bottom:0,keyboard:false,navSafeBottom:34});
});
test('non-iOS preserves actual safe area independent of hardware screen size',()=>{
  assert.equal(geometry({...base,screenHeight:950,safeBottom:34}).navSafeBottom,34);
});
test('old browsers with no visual viewport fall back to actual fixed box',()=>{
  assert.deepEqual(geometry({fixedHeight:760,safeBottom:0}),{top:0,bottom:0,keyboard:false,navSafeBottom:0});
});

test('exact build 32 iPhone geometry: legacy icon never expands beyond WebKit viewport',()=>{
  const metrics={fixedHeight:812,visualHeight:812,innerHeight:812,screenHeight:874,safeTop:62,safeBottom:34,standaloneIOS:true};
  assert.equal(legacyStatusBarGap(metrics),true);
  assert.deepEqual(geometry(metrics),{top:0,bottom:0,keyboard:false,navSafeBottom:0});
});
test('native status bar consumes space above, not below, body',()=>{
  const metrics={fixedHeight:812,visualHeight:812,innerHeight:812,screenHeight:874,safeTop:0,safeBottom:34,standaloneIOS:true};
  assert.equal(legacyStatusBarGap(metrics),false);
  assert.deepEqual(geometry(metrics),{top:0,bottom:0,keyboard:false,navSafeBottom:34});
});
test('HTML uses native iOS status bar instead of obsolete install-time override',()=>{
  const html=require('node:fs').readFileSync(require.resolve('../index.html'),'utf8');
  assert.doesNotMatch(html,/<meta[^>]+name=["']apple-mobile-web-app-status-bar-style["']/i);
  assert.match(html,/viewport-fit=cover/);
  assert.equal(require('../manifest.json').display,'standalone');
});

test('bottom nav is a floating glass pill with CSS-only position',()=>{
  const css=require('node:fs').readFileSync(require.resolve('../styles.css'),'utf8');
  const js=require('node:fs').readFileSync(require.resolve('../viewport.js'),'utf8');
  const bar=css.match(/\.bottom-nav\.tab-bar \{([^}]*)\}/)[1];
  // Floating pill: side margins, lifted bottom, full radius.
  assert.match(bar,/bottom:\s*var\(--nav-float-bottom\);/);
  assert.match(bar,/border-radius:\s*999px;/);
  assert.match(bar,/height:\s*var\(--nav-height\);/);
  assert.doesNotMatch(bar,/width:\s*100%;/);
  // Clearance counts pill height + float offset exactly once, so content
  // is never hidden behind the pill.
  assert.match(css,/--nav-clearance:\s*calc\(var\(--nav-height\) \+ var\(--nav-float-bottom\) \+ 14px\);/);
  // Position must never come from visualViewport (the jump fix).
  assert.doesNotMatch(css,/--nav-bottom(?!-)/);
  assert.doesNotMatch(js,/--nav-bottom/);
  // Resume paints the stable position: transient offsets reset on hide,
  // and pageshow/visible sync synchronously instead of one frame later.
  assert.match(js,/addEventListener\('pagehide',resetTransient\)/);
  assert.match(js,/addEventListener\('pageshow',syncNow\)/);
});
