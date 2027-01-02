const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),cp=require('node:child_process');
const R=require('../records.js'),PDF=require('../report.js');
const entry={type:'work',in:'08:00',out:'16:00',brk:0,note:'ישיבת צוות',tag:'remote'};
test('hours format rounds minutes, supports more than 24h and handles invalid data',()=>{
  assert.equal(R.formatHours(53.9,'clock'),'53:54');assert.equal(R.formatHours(1.999,'clock'),'2:00');assert.equal(R.formatHours(0,'clock'),'0:00');assert.equal(R.formatHours(NaN,'clock'),'—');assert.match(R.formatHours(8),/8[.,]0/);
});
test('filter and search compose across dates, notes, sick days, remote work and overtime',()=>{
  const h={ot125:1,ot150:0};
  assert.equal(R.matches('2026-11-26',entry,h,'צוות','remote'),true);
  assert.equal(R.matches('2026-11-26',entry,h,'26.11.2026','overtime'),true);
  assert.equal(R.matches('2026-11-26',entry,h,'','sick'),false);
  assert.equal(R.matches('2026-11-26',{type:'sick'},h,'מחלה','sick'),true);
  assert.equal(R.matches('2026-11-26',entry,h,'אין מילה','notes'),false);
});
test('audit records creates, edits and deletions while leaving unrelated days alone',()=>{
  const m={days:{a:entry,b:{...entry,out:'17:00'}}};
  const events=R.recordChanges(m,{b:entry,c:entry},{at:'2026-11-26T10:00:00Z'});
  assert.equal(events.length,3);assert.equal(events.find(e=>e.date==='a').before,null);assert.equal(events.find(e=>e.date==='c').after,null);assert.equal(events.find(e=>e.date==='b').before.out,'16:00');
  m.days.b.note='changed';assert.equal(events.find(e=>e.date==='b').after.note,'ישיבת צוות');
});
test('repeated identical save is audit-idempotent, independent of JSON key order',()=>{
  const m={days:{a:{out:'16:00',in:'08:00'}}};R.recordChanges(m,{a:{in:'08:00',out:'16:00'}});assert.equal(m.history,undefined);
});
test('audit retention is bounded without dropping the newest event',()=>{
  const m={days:{a:entry},history:Array.from({length:500},(_,i)=>({id:String(i)}))};R.recordChanges(m,{});assert.equal(m.history.length,500);assert.equal(m.history.at(-1).date,'a');
});
test('restore preserves unrelated days and refuses to overwrite a concurrent change',()=>{
  const m={days:{a:entry,b:entry}},event={date:'a',before:{...entry,out:'15:00'}};
  R.restore(m,event,entry);assert.equal(m.days.a.out,'15:00');assert.equal(m.days.b.out,'16:00');assert.throws(()=>R.restore(m,event,entry),/הרישום השתנה/);
});
test('restore can recover deletion, and removing a created record remains auditable',()=>{
  const m={days:{}};R.restore(m,{date:'a',before:entry},null);assert.deepEqual(m.days.a,entry);R.restore(m,{date:'a',before:null},entry);assert.equal(m.days.a,undefined);
});
test('PDF builder produces consistent page objects and exact byte-based xref offsets',()=>{
  const pages=[{width:10,height:20,bytes:new Uint8Array([255,216,0,10,255,217])},{width:10,height:20,bytes:new Uint8Array([255,216,255,217])}];
  const bytes=PDF.pdfFromJpegs(pages),text=Buffer.from(bytes).toString('latin1');assert.ok(text.startsWith('%PDF-1.4'));assert.match(text,/\/Count 2/);
  const xref=Number(text.match(/startxref\n(\d+)/)[1]);assert.equal(text.slice(xref,xref+4),'xref');
  for(const match of text.matchAll(/(\d{10}) 00000 n /g)){const at=Number(match[1]);assert.match(text.slice(at,at+15),/^\d+ 0 obj/);}
});
test('release metadata, package and generated assets are consistent',()=>{
  cp.execFileSync(process.execPath,['scripts/release.cjs','--check'],{cwd:require('node:path').resolve(__dirname,'..')});
  const r=require('../release.json'),p=require('../package.json');assert.equal(p.version,r.version);
  const html=fs.readFileSync(require.resolve('../index.html'),'utf8'),sw=fs.readFileSync(require.resolve('../sw.js'),'utf8');
  for(const f of ['styles.css','enhancements.js','records.js','report.js','updates.js','release.js','viewport.js']){assert.ok(html.includes(`${f}?v=${r.version}-b${r.build}`));assert.ok(sw.includes(`${f}?v=${r.version}-b${r.build}`));}
});
function updater({safe=true,controlled=true}={}){
  const elements={},listeners={};let posts=0,reloads=0,updateError=false;
  function element(id){return elements[id]??=( {hidden:true,disabled:false,textContent:'',events:{},addEventListener(k,fn){this.events[k]=fn},querySelector(){return {textContent:'',replaceChildren(){},appendChild(){}}},focus(){}} );}
  const waiting={postMessage(){posts++}},reg={waiting,addEventListener(){},async update(){if(updateError)throw Error('offline')}};
  const serviceWorker={controller:controlled?{}:null,addEventListener(k,fn){listeners[k]=fn},getRegistration:async()=>reg};
  const window={AttendanceRelease:{version:'2.0.0',build:22,notes:[]},__attendanceSwRegistrationPromise:Promise.resolve(reg),isUpdateSafe:()=>safe};
  const c=vm.createContext({window,navigator:{serviceWorker},document:{getElementById:element,querySelectorAll:()=>[],addEventListener(){}},location:{reload(){reloads++}},localStorage:{getItem(){return true}},showToast(){},console});
  vm.runInContext(fs.readFileSync(require.resolve('../updates.js'),'utf8'),c);
  return {elements,reg,listeners,posts:()=>posts,reloads:()=>reloads,safe(v){safe=v},offline(){updateError=true}};
}
const tick=()=>new Promise(r=>setImmediate(r));
test('update waits for an explicit install action and blocks open drafts',async()=>{
  const h=updater({safe:false});await tick();assert.equal(h.posts(),0);h.elements.installUpdateBtn.events.click();assert.equal(h.posts(),0);assert.match(h.elements.updateStatus.textContent,/שמור או בטל/);h.safe(true);h.elements.installUpdateBtn.events.click();assert.equal(h.posts(),1);
});
test('controller change in a different tab never forces this tab to reload',async()=>{
  const h=updater();await tick();h.reg.waiting=null;h.listeners.controllerchange();assert.equal(h.reloads(),0);assert.equal(h.elements.updateBanner.hidden,false);
});
test('first service-worker activation does not advertise a nonexistent update',async()=>{
  const h=updater({controlled:false});await tick();h.reg.waiting=null;h.elements.updateBanner.hidden=true;h.listeners.controllerchange();assert.equal(h.reloads(),0);assert.equal(h.elements.updateBanner.hidden,true);
});
test('requested update rechecks draft safety when the controller changes',async()=>{
  const h=updater();await tick();h.elements.installUpdateBtn.events.click();h.safe(false);h.reg.waiting=null;h.listeners.controllerchange();assert.equal(h.reloads(),0);h.safe(true);h.elements.installUpdateBtn.events.click();assert.equal(h.reloads(),1);
});
test('failed update checks display a retryable connectivity message',async()=>{
  const h=updater();await tick();h.offline();await h.elements.checkUpdatesBtn.events.click();assert.match(h.elements.updateStatus.textContent,/לא ניתן לבדוק/);assert.equal(h.elements.checkUpdatesBtn.disabled,false);
});
test('worker installation does not skip waiting; only an explicit message activates an upgrade',async()=>{
  const handlers={};let skips=0;let deleted=false;
  const c=vm.createContext({self:{addEventListener:(k,fn)=>handlers[k]=fn,skipWaiting:async()=>{skips++}},caches:{open:async()=>({put:async()=>{}}),delete:async()=>{deleted=true}},fetch:async()=>({ok:true}),Response});
  vm.runInContext(fs.readFileSync(require.resolve('../sw.js'),'utf8'),c);
  let pending;handlers.install({waitUntil:p=>pending=p});await pending;assert.equal(skips,0);assert.equal(deleted,false);handlers.message({data:{type:'SKIP_WAITING'},waitUntil:p=>pending=p});await pending;assert.equal(skips,1);
});
test('partial release download is rejected and its incomplete cache is removed',async()=>{
  const handlers={};let deleted=false;
  const c=vm.createContext({self:{addEventListener:(k,fn)=>handlers[k]=fn},caches:{open:async()=>({put:async()=>{}}),delete:async()=>{deleted=true}},fetch:async path=>({ok:!path.includes('styles.css')}),Response});
  vm.runInContext(fs.readFileSync(require.resolve('../sw.js'),'utf8'),c);let pending;handlers.install({waitUntil:p=>pending=p});await assert.rejects(pending,/Incomplete/);assert.equal(deleted,true);
});

test('app is named נוכחות (no plus) with the PNG icon wired everywhere',()=>{
  const manifest=require('../manifest.json');
  assert.equal(manifest.name,'נוכחות');assert.equal(manifest.short_name,'נוכחות');
  assert.ok(manifest.icons.some(i=>i.src==='icon-512.png'&&i.type==='image/png'&&i.purpose==='any'));
  assert.ok(manifest.icons.some(i=>i.src==='icon-512.png'&&i.purpose==='maskable'));
  const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
  assert.match(html,/<title>נוכחות<\/title>/);
  assert.match(html,/rel="icon" type="image\/png" sizes="512x512" href="icon-512\.png"/);
  assert.match(html,/property="og:image" content="icon-512\.png"/);
  assert.doesNotMatch(html,/נוכחות\+/);
  assert.doesNotMatch(html,/icon\.svg/);
  const sw=fs.readFileSync(require.resolve('../sw.js'),'utf8');
  assert.match(sw,/'\.\/icon-512\.png'/);assert.doesNotMatch(sw,/icon\.svg/);assert.doesNotMatch(sw,/נוכחות\+/);
});

test('today home: status first, month summary row, recent shifts, detail collapsed',()=>{
  const app=fs.readFileSync(require.resolve('../app.js'),'utf8');
  const css=fs.readFileSync(require.resolve('../styles.css'),'utf8');
  const status=app.indexOf('today-status-card'),summary=app.indexOf('month-summary-card',status),recent=app.indexOf('recent-card',summary),details=app.indexOf('class="today-details"',recent);
  assert.ok(status>0&&summary>status&&recent>summary&&details>recent);
  assert.match(app,/class="today-details">\s*<summary>פרטי החודש<\/summary>/);
  assert.match(app,/recentShiftsHTML\(calc\)/);
  assert.match(css,/\.today-status-card \.shift-timer\{[^}]*clamp\(44px/);
  assert.match(css,/\.shift-widget\.idle \.shift-btn \{\s*min-height: 72px;/);
  assert.match(css,/\.shift-widget\.idle>\.shift-btn,main\.today-active \.shift-actions\{position:fixed;[^}]*bottom:calc\(var\(--viewport-bottom\) \+ var\(--nav-clearance\)/);
  // Round button is part of the nav bar: centre slot in a 5-slot grid,
  // moved into the bar by wireShiftWidget, whole and not floating above.
  assert.match(css,/\.bottom-nav\.tab-bar\{display:grid;grid-template-columns:1fr 1fr 84px 1fr 1fr/);
  assert.match(css,/\.nav-clock-slot \.shift-btn\.round-primary\{position:absolute;left:50%;top:50%;transform:translate\(-50%,-56%\);[^}]*width:76px;height:76px/);
  assert.match(app,/navClockSlot/);assert.match(app,/slot\.replaceChildren\(roundBtn\)/);
  assert.match(app,/round-primary','כניסה'/);assert.match(app,/round-primary','יציאה'/);
  assert.match(css,/\.shift-btn\.round-primary\{[^}]*width:112px;height:112px;[^}]*border-radius:50%/);
  assert.match(css,/\.lp-ring-progress\{[^}]*stroke-dasharray:301\.6/);
  // Active/on-break dock: round button centred exactly like idle, break is a chip.
  assert.match(css,/\.shift-widget:is\(\.active,\.on-break\) \.shift-actions\{bottom:calc\(var\(--viewport-bottom\) \+ var\(--nav-float-bottom\) \+ var\(--nav-height\) \+ 10px\);height:40px\}/);
  assert.match(css,/\.shift-actions \.shift-btn\.round-primary\{position:absolute;inset-inline:0;bottom:0;margin-inline:auto\}/);
  assert.match(css,/\.shift-actions \.shift-btn:not\(\.round-primary\)\{position:absolute;[^}]*border-radius:999px/);
  assert.match(app,/startBreakBtn','',ICONS\.coffee\+'הפסקה'/);
  assert.match(app,/כניסה עכשיו — החזיקו לחיצה כדי לאשר/);assert.match(app,/aria-label=/);
  const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
  for(const style of ['straight','wavy','segmented','dots','gradient']){assert.match(html,new RegExp('data-progress-style="'+style+'"'));assert.match(css,new RegExp('data-progress="'+style+'"|data-style="'+style+'"'))}
  assert.match(app,/progressStyle: 'straight'/);assert.match(app,/applySettingsOptimistically\(\{ progressStyle:/);
  // Settings apply optimistically; theme-color/color-scheme track the theme.
  assert.match(app,/function queueSettingsSave/);assert.match(app,/function applySettingsOptimistically/);
  assert.match(app,/applySettingsOptimistically\(\{ themeMode:/);
  assert.match(app,/meta\[name="theme-color"\]/);assert.match(app,/style\.colorScheme/);
  assert.match(html,/name="theme-color" media="\(prefers-color-scheme: dark\)" content="#0f161d"/);
  assert.match(css,/html\[data-theme="dark"\],html\[data-theme="dark"\] body\{background-color:#0f161d\}/);
  assert.match(css,/\.status-bar-fill\{position:fixed;top:0;/);
  assert.match(html,/name="color-scheme" content="light dark"/);
  assert.match(css,/html\[data-theme="dark"\]\{color-scheme:dark\}/);
  assert.match(app,/שעות צפויות החודש/);assert.match(app,/שכר נטו צפוי/);assert.match(app,/AttendancePlanner\.forecast/);
});

test('accessibility: pressed states, labels, alert/status roles, RTL month arrows',()=>{
  const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
  const app=fs.readFileSync(require.resolve('../app.js'),'utf8');
  const css=fs.readFileSync(require.resolve('../styles.css'),'utf8');
  for(const marker of ['aria-label="ערכת נושא: מערכת" aria-pressed="false"',
    'aria-label="צבע מבטא: כחול־אפור" aria-pressed="false"','id="authError" class="auth-msg auth-error" role="alert"',
    'id="setRate" step="0.01" min="0" inputmode="decimal"'])assert.ok(html.includes(marker),marker);
  // Bronze swatch shows the real blue-gray accent, not the old gold.
  assert.ok(html.includes('linear-gradient(155deg,#a9c2d6,#6e8ca6)'));
  assert.ok(!html.includes('#d4ac72'));
  for(const marker of ['aria-label="תגית: מהבית" aria-pressed="false"','aria-label="תצוגת לוח"',
    '<p class="insights-empty" role="status">טוען סיכום…</p>',
    'id="prevMonth" aria-label="חודש קודם">›','id="nextMonth" aria-label="חודש הבא">‹',
    'הסרת רכיב ניכוי:','הסרת תוספת:','escapeHtml(d.percent)'])assert.ok(app.includes(marker),marker);
  assert.match(css,/button:focus-visible,\s*summary:focus-visible \{\s*outline: 3px solid var\(--accent-text\);/);
  assert.match(css,/\.earlier-popover\{[^}]*max-width:calc\(100vw - 24px\);[^}]*flex-wrap:wrap|\.earlier-popover\{[^}]*flex-wrap:wrap;[^}]*max-width:calc\(100vw - 24px\)/);
  const enhancements=fs.readFileSync(require.resolve('../enhancements.js'),'utf8');
  assert.ok(enhancements.includes('escapeHtml(monthData.days[d].in)'));
});
