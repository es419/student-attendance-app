const {chromium}=require('playwright');
const fs=require('fs'),path=require('path'),http=require('http'),assert=require('node:assert/strict');
const outputDir=path.resolve(process.env.BROWSER_ARTIFACT_DIR||fs.mkdtempSync(path.join(require('os').tmpdir(),'attendance-ui-')));fs.mkdirSync(outputDir,{recursive:true});
const root=path.resolve(__dirname,'..'),release=require('../release.json');let workerBuild=release.build;
const mock=fs.readFileSync(path.join(root,'tests/fixtures/supabase-mock.js'),'utf8');
const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://localhost'),p=path.join(root,decodeURIComponent(u.pathname)),file=p.endsWith('/')?p+'index.html':p;try{let b=fs.readFileSync(file);if(file.endsWith('/vendor/supabase.js'))b=Buffer.from(mock);if(file.endsWith('sw.js'))b=Buffer.from(b.toString().replace(`attendance-shell-${release.version}-b${release.build}`,`attendance-shell-${release.version}-b${workerBuild}`));if(file.endsWith('release.js'))b=Buffer.from(b.toString().replace(`"build":${release.build}`,`"build":${workerBuild}`));res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':file.endsWith('.json')?'application/json':file.endsWith('.woff2')?'font/woff2':'application/octet-stream');res.setHeader('Cache-Control','no-store');res.end(b)}catch{res.statusCode=404;res.end('missing')}});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
try{browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{}),args:process.env.BROWSER_SINGLE_PROCESS?['--no-sandbox','--single-process','--no-zygote']:[]});
const context=await browser.newContext({viewport:{width:390,height:844},timezoneId:'Asia/Jerusalem',serviceWorkers:'block',reducedMotion:'reduce'});const page=await context.newPage(),errors=[];page.on('pageerror',e=>{errors.push(String(e));console.log('PAGE_ERROR',String(e))});
await page.route('**/*',route=>{const u=new URL(route.request().url());if(u.pathname.endsWith('/vendor/supabase.js'))return route.fulfill({body:mock,contentType:'text/javascript'});if(u.hostname!=='127.0.0.1')return route.abort();return route.continue()});
page.on('dialog',d=>d.accept());await page.clock.install({time:new Date('2026-11-26T14:00:00+02:00')});await page.goto('http://127.0.0.1:'+server.address().port+'/');await page.locator('#netHero').waitFor();if(await page.locator('#releaseNotes').isVisible())await page.locator('#closeReleaseNotes').click();
await page.evaluate(()=>{settings.themeMode='dark';settings.accentColor='teal';applyTheme()});await page.screenshot({path:path.join(outputDir,'v2-today.png')});
assert.equal(await page.locator('.bottom-nav [data-tab]').count(),3);const cardStyle=await page.evaluate(()=>{const w=getComputedStyle(document.querySelector('.shift-widget')),l=getComputedStyle(document.querySelector('.month-summary-card')),b=document.querySelector('.shift-btn').getBoundingClientRect();return {wr:w.borderTopLeftRadius,lr:l.borderTopLeftRadius,shadow:w.boxShadow,margin:w.marginBottom,btnHeight:b.height}});assert.ok(['0px','20px'].includes(cardStyle.wr));assert.equal(cardStyle.lr,'20px');assert.equal(cardStyle.margin,'0px');assert.ok(cardStyle.btnHeight>=58,'clock in/out is a clear primary action');assert.equal(await page.locator('#salaryDetails').getAttribute('open'),null);
// The round clock button must occupy the exact same circle before and
// after clock-in; break/return is a small side chip that never overlaps it.
const clockRect=async id=>page.locator(id).evaluate(el=>{const r=el.getBoundingClientRect();return [r.x,r.y,r.width,r.height]});
const idleRect=await clockRect('#clockInBtn');
const navTop=await page.locator('.bottom-nav').evaluate(el=>el.getBoundingClientRect().top);
assert.ok(idleRect[1]<navTop&&idleRect[1]+idleRect[3]>navTop+20,'round button is part of the nav bar, overlapping its top edge, not floating above it');assert.ok(await page.evaluate(()=>{const b=document.getElementById('clockInBtn'),n=document.querySelector('.bottom-nav'),r=b.getBoundingClientRect(),nr=n.getBoundingClientRect();return n.contains(b)&&Math.abs((r.x+r.width/2)-(nr.x+nr.width/2))<=1&&document.elementFromPoint(r.x+r.width/2,r.y+r.height-4)===b||b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height-4))}),'clock button lives in the nav centre slot and its bottom edge is drawn whole, not cut by the pill');
assert.ok(await page.evaluate(()=>!!document.querySelector('#clockInBtn .haptic-switch input[switch]')),'clock-in button carries iOS switch haptic overlay');
const earlierRect=await clockRect('#earlierEntryToggle');assert.ok(Math.abs((earlierRect[0]+earlierRect[2]/2)-(idleRect[0]+idleRect[2]/2))<=1,'earlier-entry chip centred above clock button: '+JSON.stringify({earlierRect,idleRect}));assert.ok(earlierRect[1]+earlierRect[3]<=idleRect[1]+6,'earlier-entry chip sits directly above the circle, not floating aside');
assert.deepEqual(await page.evaluate(()=>{const calls=[];Object.defineProperty(navigator,'vibrate',{configurable:true,value:p=>{calls.push(p);return true}});clockHaptic('in');clockHaptic('out');return calls}),[[18,40,18],[32,50,32]],'clock haptic vibrate patterns in/out');
const jan=await page.evaluate(()=>{const f=AttendancePlanner.forecast({target:120,weekly:[12,0,0,7,0,0,0],overrides:{}},new Date(2027,0,1,12),{},null,new Date(2027,0,2,12),40);return {expected:f.expected,breakdown:f.breakdown.map(b=>[b.weekday,b.hours,b.count])}});
assert.equal(jan.expected,88,'Sun 12h + Wed 7h in Jan 2027 is 88 expected hours');
assert.deepEqual(jan.breakdown,[[0,12,5],[3,7,4]]);
await page.evaluate(()=>{activeSession={date:'2026-11-26',checkIn:'08:00',breaks:[]};render()});
await page.locator('#clockOutBtn').waitFor();
const activeRect=await clockRect('#clockOutBtn');console.log('CLOCK_RECTS',idleRect,activeRect);assert.ok(Math.abs(activeRect[0]-idleRect[0])<=1&&Math.abs(activeRect[2]-idleRect[2])<=1&&Math.abs(activeRect[3]-idleRect[3])<=1,'clock-out button same x/size as clock-in: '+JSON.stringify({idleRect,activeRect}));assert.ok(Math.abs(activeRect[1]-idleRect[1])<=1,'clock-out button same y as clock-in, inside the nav bar');
const breakRect=await clockRect('#startBreakBtn');
assert.ok(breakRect[3]<=44&&breakRect[2]<120,'break is a small chip, not a large button');
assert.ok(breakRect[0]>=idleRect[0]+idleRect[2]||breakRect[0]+breakRect[2]<=idleRect[0]||breakRect[1]+breakRect[3]<=idleRect[1],'break chip does not overlap the round button');
await page.screenshot({path:path.join(outputDir,'v2-active-shift.png')});
await page.evaluate(()=>{activeSession.breaks=[{start:'13:00',end:null}];render()});
await page.locator('#endBreakBtn').waitFor();
const breakClockRect=await clockRect('#clockOutBtn');console.log('CLOCK_RECT_BREAK',breakClockRect);assert.ok(Math.abs(breakClockRect[0]-idleRect[0])<=1&&Math.abs(breakClockRect[1]-idleRect[1])<=1,'clock-out button same place in nav on break: '+JSON.stringify({idleRect,breakClockRect}));
await page.evaluate(()=>{activeSession=null;render()});
await page.locator('#clockInBtn').waitFor();
// Theme changes apply instantly, status-bar colour included, without
// waiting for the settings save to round-trip to the server.
for(const [mode,color] of [['light','#eef2f5'],['dark','#0f161d']]){
  await page.evaluate(m=>applySettingsOptimistically({themeMode:m}),mode);
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),mode,'theme applies immediately');
  assert.equal(await page.evaluate(()=>document.getElementById('themeColorMeta').content),color,'theme-color follows theme');
  assert.ok(await page.evaluate(c=>[...document.querySelectorAll('meta[name="theme-color"]')].every(m=>m.content===c),color),'all theme-color metas follow theme');
}
await page.locator('.today-details > summary').evaluate(el=>el.scrollIntoView({block:'center'}));await page.locator('.today-details > summary').click();await page.locator('#salaryDetails summary').evaluate(el=>el.scrollIntoView({block:'center'}));await page.locator('#salaryDetails summary').click();await page.locator('.pay-breakdown').waitFor();await page.locator('#salaryDetails summary').evaluate(el=>el.scrollIntoView({block:'center'}));await page.locator('#salaryDetails summary').click();await page.locator('.today-details > summary').evaluate(el=>el.scrollIntoView({block:'center'}));await page.locator('.today-details > summary').click();
await page.locator('[data-tab="shifts"]').click();await page.locator('#shiftSearch').fill('existing');assert.equal(await page.locator('.entry-row').count(),1);await page.locator('#clearShiftFilters').click();assert.equal(await page.locator('.entry-row').count(),2);
await page.locator('#shiftFilter').selectOption('sick');assert.equal(await page.locator('.entry-row').count(),1);await page.locator('#clearShiftFilters').click();
await page.locator('.entry-row[data-date="2026-11-20"]').click();await page.locator('#duplicateEntryBtn').click();assert.equal(await page.locator('#entryDate').inputValue(),'');assert.equal(await page.locator('#entryIn').inputValue(),'08:00');await page.locator('#entryDate').fill('2026-11-20');await page.locator('#entryForm button[type="submit"]').click();await page.waitForFunction(()=>!entrySaving);assert.match(await page.locator('#toast').innerText(),/כבר קיים רישום/);assert.equal(await page.evaluate(()=>window.__db['attendance:2026-11'].days['2026-11-20'].out),'16:00');await page.locator('#entryDate').fill('2026-11-22');await page.locator('#entryForm button[type="submit"]').click();await page.locator('#entryEditorOverlay').waitFor({state:'hidden'});
assert.ok(await page.evaluate(()=>window.__db['attendance:2026-11'].days['2026-11-22']));assert.ok(await page.evaluate(()=>window.__db['attendance:2026-11'].history.length>0));
await page.locator('.entry-row[data-date="2026-11-22"]').click();await page.locator('#entryOut').fill('17:00');await page.locator('#entryForm button[type="submit"]').click();await page.locator('#entryEditorOverlay').waitFor({state:'hidden'});
await page.locator('#monthHistoryBtn').click();await page.locator('[data-restore="0"]').waitFor();await page.locator('[data-restore="0"]').click();await page.locator('#historyOverlay').waitFor({state:'hidden'});assert.equal(await page.evaluate(()=>window.__db['attendance:2026-11'].days['2026-11-22'].out),'16:00');
await page.screenshot({path:path.join(outputDir,'v2-shifts.png')});
await page.locator('#settingsToggle').click();await page.locator('#settingsDrawer .set-group summary').filter({hasText:'מראה ותצוגה'}).click();await page.locator('#setHoursFormat').selectOption('clock');await page.locator('#saveSettings').click();await page.locator('#drawerOverlay').waitFor({state:'hidden'});assert.equal(await page.evaluate(()=>settings.hoursFormat),'clock');await page.locator('[data-tab="today"]').click();assert.match(await page.locator('.month-summary-row').innerText(),/\d+:\d\d/);
await page.locator('#settingsToggle').click();await page.locator('#settingsDrawer.open').waitFor();await page.screenshot({path:path.join(outputDir,'v2-settings.png')});await page.locator('#settingsClose').click();await page.locator('#drawerOverlay').waitFor({state:'hidden'});
await page.locator('[data-tab="shifts"]').click();await page.locator('.export-menu summary').click();await page.locator('#exportPdfBtn').click();await page.locator('#reportReady').waitFor({state:'visible'});const download=page.waitForEvent('download');await page.locator('#downloadPdfBtn').click();await (await download).saveAs(path.join(outputDir,'attendance-v2-report.pdf'));assert.ok(fs.readFileSync(path.join(outputDir,'attendance-v2-report.pdf')).subarray(0,8).toString().startsWith('%PDF'));await page.locator('#closeReportReady').click();
for(const width of [320,390,620]){await page.setViewportSize({width,height:844});for(const theme of ['dark','light']){await page.evaluate(t=>{settings.themeMode=t;applyTheme()},theme);for(const tab of ['today','shifts','insights']){await page.locator('[data-tab="'+tab+'"]').click();await page.waitForTimeout(30);const widths=await page.evaluate(()=>({width:innerWidth,doc:document.documentElement.scrollWidth,main:document.querySelector('main').scrollWidth,client:document.querySelector('main').clientWidth}));console.log('LAYOUT',width,theme,tab,widths);assert.ok(widths.doc<=width+1);assert.ok(widths.main<=widths.client+1);const nav=await page.evaluate(()=>{const el=document.querySelector('.bottom-nav'),r=el.getBoundingClientRect(),style=getComputedStyle(el),app=document.getElementById('appRoot').getBoundingClientRect(),button=el.querySelector('.tab-btn.active').getBoundingClientRect();return {left:r.left,right:r.right,bottom:r.bottom,top:r.top,height:r.height,glass:style.backdropFilter,position:style.position,radius:style.borderTopLeftRadius,buttonHeight:button.height,appLeft:app.left,appRight:app.right,appBottom:app.bottom,hit:[r.top+2,r.bottom-2].every(y=>el.contains(document.elementFromPoint(r.left+24,y))),scrollBottom:document.querySelector('#appScroll').getBoundingClientRect().bottom,selected:el.querySelector('.tab-btn.active').getAttribute('aria-current')}});assert.ok(Math.abs(nav.left-nav.appLeft-16)<=1&&Math.abs(nav.appRight-nav.right-16)<=1,'pill floats with 16px side margins');assert.ok(Math.abs(nav.bottom-(844-12))<=1&&Math.abs(nav.bottom-(nav.appBottom-12))<=1,'pill floats 12px above the bottom edge');assert.ok(nav.height>=60&&nav.height<=64);assert.ok(parseFloat(nav.radius)>=31,'fully rounded pill');assert.ok(nav.buttonHeight>=44);assert.equal(nav.position,'absolute');assert.ok(nav.hit,'entire navigation is drawable and hit-testable');assert.ok(Math.abs(nav.scrollBottom-844)<=1,'scroll viewport continues beneath the bar');assert.equal(nav.selected,'page');if(tab==='shifts'){const clear=await page.evaluate(()=>{const list=document.querySelector('#entriesContainer');const scroller=list;scroller.scrollTop=scroller.scrollHeight;const last=list.querySelector('.swipe-wrap:last-child');return !last||last.getBoundingClientRect().bottom<=document.querySelector('.bottom-nav').getBoundingClientRect().top-10});assert.ok(clear,'last shift must scroll clear of the bottom bar')}}}}
await page.setViewportSize({width:390,height:844});await page.locator('[data-tab="today"]').click();const navRect=()=>page.locator('.bottom-nav').evaluate(el=>{const r=el.getBoundingClientRect();return [r.left,r.top,r.width,r.height]});const rectBefore=await navRect();await page.locator('[data-tab="shifts"]').click();assert.deepEqual(await navRect(),rectBefore,'switching tabs never moves the bar');const activeStyle=await page.evaluate(()=>{const el=document.querySelector('.bottom-nav');return {active:getComputedStyle(el.querySelector('.tab-btn.active')).color,inactive:getComputedStyle(el.querySelector('.tab-btn:not(.active)')).color}});assert.notEqual(activeStyle.active,activeStyle.inactive,'active tab is marked by colour');await page.waitForTimeout(450);const indicator=await page.evaluate(()=>{const el=document.querySelector('.bottom-nav'),ind=el.querySelector('.pill-indicator').getBoundingClientRect(),btn=el.querySelector('.tab-btn.active').getBoundingClientRect();return {dx:Math.abs((ind.left+ind.width/2)-(btn.left+btn.width/2)),dw:Math.abs(ind.width-btn.width),active:el.dataset.active}});assert.equal(indicator.active,'shifts');assert.ok(indicator.dx<=1&&indicator.dw<=1,'bronze indicator slides under the active tab');await page.locator('[data-tab="insights"]').click();await page.waitForTimeout(450);const indicator2=await page.evaluate(()=>{const el=document.querySelector('.bottom-nav'),ind=el.querySelector('.pill-indicator').getBoundingClientRect(),btn=el.querySelector('.tab-btn.active').getBoundingClientRect();return Math.abs((ind.left+ind.width/2)-(btn.left+btn.width/2))});assert.ok(indicator2<=1,'indicator reaches the last tab in RTL');await page.locator('[data-tab="today"]').click();await page.screenshot({path:path.join(outputDir,'bottom-bar-light.png')});await page.evaluate(()=>{settings.themeMode='dark';applyTheme()});await page.screenshot({path:path.join(outputDir,'bottom-bar-dark.png')});
// Simulate the iPhone home-indicator inset without relying on a particular
// desktop browser's implementation of env(safe-area-inset-bottom).
await page.setViewportSize({width:320,height:568});
await page.evaluate(()=>{
  document.getElementById('viewportProbe').style.paddingBottom='34px';window.dispatchEvent(new Event('resize'));
  settings.themeMode='light';settings.accentColor='copper';applyTheme();
  // Populate the list so the last item would be obscured without scroll padding.
  for(let i=1;i<=19;i++)monthData.days['2026-11-'+String(i).padStart(2,'0')]={type:'work',in:'08:00',out:'16:00',brk:0};
  render();
});
await page.waitForFunction(()=>document.documentElement.style.getPropertyValue('--nav-safe-bottom')==='34px');
for(const tab of ['today','shifts','insights']){
  await page.locator('[data-tab="'+tab+'"]').click();
  if(tab==='insights')await page.locator('.insight-card').waitFor();
  const geometry=await page.evaluate(()=>{
    const root=document.documentElement,nav=document.querySelector('.bottom-nav'),r=nav.getBoundingClientRect();
    const panel=document.querySelector('[data-panel="'+nav.dataset.active+'"]');
    const area=panel.querySelector('.scroll-area'),scroller=getComputedStyle(area).overflowY==='visible'?panel:area;
    scroller.scrollTop=scroller.scrollHeight;
    const content=[...area.children].filter(e=>e.getBoundingClientRect().height).pop()||area;
    return {bottom:innerHeight-r.bottom,clearance:parseFloat(getComputedStyle(scroller).paddingBottom),navTop:r.top,lastBottom:content.getBoundingClientRect().bottom,tab:nav.dataset.active};
  });
  assert.equal(geometry.bottom,38,'pill floats above the safe area (34px inset + 4px)');
  assert.equal(geometry.clearance,tab==='today'?158:114,'scrollable clearance includes pill, float offset and round clock button on today');
  assert.ok(geometry.lastBottom<=geometry.navTop-10,'last content scrolls above the bar');
  assert.equal(geometry.tab,tab);
}
// Only the list moves; the header, month controls and bar stay put.
await page.setViewportSize({width:320,height:700});
await page.locator('[data-tab="shifts"]').click();
const scrollGeometry=await page.evaluate(()=>{
  const list=document.getElementById('entriesContainer'),header=document.querySelector('.topbar'),month=document.querySelector('.month-select'),nav=document.querySelector('.bottom-nav'),row=list.querySelector('.entry-row'),app=document.getElementById('appRoot');
  list.scrollTop=0;
  const start={header:header.getBoundingClientRect().top,month:month.getBoundingClientRect().top,nav:nav.getBoundingClientRect().top,row:row.getBoundingClientRect().top};
  list.scrollTop=150;
  const page=[document.documentElement.scrollTop,document.body.scrollTop,document.getElementById('appScroll').scrollTop,document.querySelector('[data-panel="shifts"]').scrollTop];
  return {offset:list.scrollTop,headerDelta:start.header-header.getBoundingClientRect().top,monthDelta:start.month-month.getBoundingClientRect().top,
    rowDelta:start.row-row.getBoundingClientRect().top,navDelta:nav.getBoundingClientRect().top-start.nav,page,
    scrollBottom:document.getElementById('appScroll').getBoundingClientRect().bottom,appBottom:app.getBoundingClientRect().bottom,
    nested:[...document.querySelectorAll('#appScroll,main,.tab-panel:not([hidden])')].map(el=>getComputedStyle(el).overflowY)};
});
assert.equal(scrollGeometry.offset,150);
assert.equal(scrollGeometry.headerDelta,0,'header stays put');
assert.equal(scrollGeometry.monthDelta,0,'month controls stay put');
assert.ok(Math.abs(scrollGeometry.rowDelta-150)<=1,'only the shifts list scrolls');
assert.equal(scrollGeometry.navDelta,0,'bar stays anchored while content moves');
assert.deepEqual(scrollGeometry.page,[0,0,0,0],'the page itself never scrolls');
assert.equal(scrollGeometry.scrollBottom,scrollGeometry.appBottom,'scroll surface fills the frame behind the bar');
assert.deepEqual(scrollGeometry.nested,['hidden','visible','visible']);
// On short screens (<=640px tall) the controls would crowd the list out, so the whole panel scrolls instead.
await page.setViewportSize({width:320,height:568});
const shortScreen=await page.evaluate(()=>{const panel=document.querySelector('[data-panel="shifts"]'),list=document.getElementById('entriesContainer');panel.scrollTop=panel.scrollHeight;const last=[...list.querySelectorAll('.swipe-wrap')].pop();
  return {panel:getComputedStyle(panel).overflowY,list:getComputedStyle(list).overflowY,scrolls:panel.scrollHeight>panel.clientHeight,clear:last.getBoundingClientRect().bottom<=document.querySelector('.bottom-nav').getBoundingClientRect().top-8};});
assert.deepEqual([shortScreen.panel,shortScreen.list,shortScreen.scrolls,shortScreen.clear],['auto','visible',true,true],'short screens scroll the whole panel and keep the last shift clear of the bar');
await page.locator('[data-tab="today"]').click();await page.locator('[data-tab="shifts"]').click();
await page.setViewportSize({width:320,height:700});await page.evaluate(()=>{document.getElementById('entriesContainer').scrollTop=150});await page.setViewportSize({width:320,height:700});
await page.locator('[data-tab="today"]').click();
await page.locator('[data-tab="shifts"]').click();
assert.equal(await page.locator('#entriesContainer').evaluate(el=>el.scrollTop),150,'tab scroll position is preserved');
await page.setViewportSize({width:320,height:568});await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
await page.evaluate(()=>{
  const root=document.documentElement;root.classList.add('keyboard-open');
  root.style.setProperty('--viewport-bottom','218px');root.style.setProperty('--viewport-top','0px');
});
assert.ok(await page.locator('.bottom-nav').isHidden(),'keyboard hides the bar');
assert.equal(await page.locator('#appRoot').evaluate(el=>Math.round(el.getBoundingClientRect().height)),350);
await page.evaluate(()=>{
  const root=document.documentElement;root.classList.remove('keyboard-open');
  document.getElementById('viewportProbe').style.removeProperty('padding-bottom');
  root.style.setProperty('--viewport-bottom','0px');window.dispatchEvent(new Event('resize'));
});
assert.ok(await page.locator('.bottom-nav').isVisible(),'bar returns with keyboard dismissal');
await page.waitForFunction(()=>document.documentElement.style.getPropertyValue('--nav-safe-bottom')==='0px');
// The browser may expose a shorter drawable viewport than its reported screen.
await page.evaluate(()=>document.documentElement.style.setProperty('--viewport-bottom','60px'));
const crop=await page.evaluate(()=>{
  const app=document.getElementById('appRoot').getBoundingClientRect(),nav=document.querySelector('.bottom-nav'),r=nav.getBoundingClientRect();
  return {bottom:app.bottom,navBottom:r.bottom,hit:nav.contains(document.elementFromPoint(r.left+r.width/2,r.bottom-2))};
});
assert.equal(crop.bottom,508);assert.ok(Math.abs(crop.navBottom-(crop.bottom-12))<=1&&crop.hit,'pill floats above the frame bottom');
await page.evaluate(()=>{document.documentElement.style.setProperty('--viewport-bottom','0px');window.dispatchEvent(new Event('resize'));});
// Layout regressions: status messages must not move the brand; settings content
// scrolls independently of its header/footer, including on short mobile screens.
for(const width of [320,390,620]){
  await page.setViewportSize({width,height:568});
  const positions=await page.evaluate(()=>{
    document.getElementById('appScroll').scrollTop=0;
    const status=document.querySelector('#syncStatus'),original=status.textContent;
    const result=['שומר…','נשמר בענן','פעולה לא נשמרה','מחובר לחשבון'].map(text=>{
      status.textContent=text;
      const brand=document.querySelector('.brand').getBoundingClientRect();
      return [brand.x,brand.y,document.querySelector('.topbar').getBoundingClientRect().height];
    });
    status.textContent=original;return result;
  });
  for(const position of positions)assert.deepEqual(position,positions[0],'sync status must not move the header');
  await page.locator('#settingsToggle').click();
  const payGroup=page.locator('.set-group').filter({has:page.locator('summary').filter({hasText:'שכר ושעות'})});
  if(await payGroup.getAttribute('open')===null)await payGroup.locator('summary').click();
  const settingsLayout=await page.evaluate(()=>{
    const group=document.querySelector('.set-group[open]'),save=document.querySelector('.settings-save');
    const before=save.getBoundingClientRect();group.scrollTop=group.scrollHeight;
    const after=save.getBoundingClientRect(),content=group.getBoundingClientRect();
    return {before:before.y,after:after.y,bottom:after.bottom,contentBottom:content.bottom,scroll:group.scrollTop,overflow:group.scrollHeight>group.clientHeight};
  });
  assert.equal(settingsLayout.before,settingsLayout.after,'settings save action stays fixed while scrolling');
  assert.ok(settingsLayout.bottom<=568&&settingsLayout.contentBottom<=settingsLayout.after+1);
  assert.ok(settingsLayout.overflow&&settingsLayout.scroll>0,'long settings must scroll');
  await page.locator('#settingsClose').click();
  await page.locator('#drawerOverlay').waitFor({state:'hidden'});
}
{
  await page.locator('[data-tab=today]').click();
  const lazy=await page.evaluate(()=>({cards:document.querySelectorAll('#entriesContainer .entry-card, #entriesContainer .entry').length}));
  await page.locator('[data-tab=shifts]').click();
  assert.ok(await page.evaluate(()=>document.getElementById('entriesContainer').children.length>0),'shifts list is built on demand');
  await page.locator('[data-tab=today]').click();
  assert.equal(lazy.cards,0,'shifts list is not built while on another tab');
}
assert.deepEqual(errors,[]);console.log('APP_FEATURES_PASSED');await context.close();
// Real service-worker update, waiting-worker UI and draft protection.
await browser.close();browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{}),args:process.env.BROWSER_SINGLE_PROCESS?['--no-sandbox','--single-process','--no-zygote']:[]});const uc=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'allow',reducedMotion:'reduce'}),up=await uc.newPage();up.on('pageerror',e=>console.log('UPDATE_PAGE_ERROR',String(e)));up.on('console',m=>{if(m.type()==='error')console.log('UPDATE_CONSOLE_ERROR',m.text())});
await up.route('**/vendor/supabase.js',r=>r.fulfill({body:mock,contentType:'text/javascript'}));await up.goto('http://127.0.0.1:'+server.address().port+'/');await up.locator('#netHero').waitFor();if(await up.locator('#releaseNotes').isVisible())await up.locator('#closeReleaseNotes').click();await up.waitForFunction(()=>!!navigator.serviceWorker.controller);
workerBuild=release.build+1;await up.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update()});await up.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration())?.waiting);await up.locator('#updateBanner').waitFor({state:'visible',timeout:20000});
await up.locator('#payslipDetails summary').evaluate(el=>el.scrollIntoView({block:'center'}));await up.locator('#payslipDetails summary').click();await up.locator('#actualPayslipGross').fill('1234');await up.locator('#installUpdateBtn').click();assert.equal(await up.locator('#actualPayslipGross').inputValue(),'1234');assert.match(await up.locator('#toast').innerText(),/שמור או בטל/);await up.evaluate(()=>render());assert.equal(await up.locator('#actualPayslipGross').inputValue(),'1234');await up.locator('#cancelPayslipDraft').click();
await up.locator('[data-tab="shifts"]').click();await up.locator('#addEntryBtn').click();await up.locator('#entryNote').fill('unsaved draft');await up.locator('#installUpdateBtn').click();assert.equal(await up.locator('#entryNote').inputValue(),'unsaved draft');assert.match(await up.locator('#toast').innerText(),/שמור או בטל/);
await up.locator('#entryEditorClose').click();await up.locator('#entryEditorOverlay').waitFor({state:'hidden'});await up.locator('#installUpdateBtn').click();await up.waitForFunction(b=>window.AttendanceRelease?.build===b,workerBuild,{timeout:20000});await up.waitForTimeout(2000);await up.screenshot({path:path.join(outputDir,'v2-update-debug.png')});await up.locator('#netHero').waitFor();assert.ok(await up.locator('#netHero').count());console.log('REAL_UPDATE_AND_DRAFT_PROTECTION_PASSED');await uc.close();
}finally{if(browser)await browser.close();server.close()}})().catch(e=>{console.error(e);process.exitCode=1});
