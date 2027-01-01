// WebKit regression suite: a desktop WebKit engine with iPhone-like dimensions.
// This is not a substitute for a real installed iOS PWA.
const {webkit,devices}=require('playwright');
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const mock=fs.readFileSync(path.join(root,'tests/fixtures/supabase-mock.js'));
const server=http.createServer((req,res)=>{
  try{
    const pathname=new URL(req.url,'http://127.0.0.1').pathname;
    const file=path.join(root,pathname==='/'?'index.html':pathname);
    const ext=path.extname(file);
    res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.png':'image/png'})[ext]||'application/octet-stream');
    res.setHeader('Cache-Control','no-store');
    res.end(pathname==='/vendor/supabase.js'?mock:fs.readFileSync(file));
  }catch{res.statusCode=404;res.end('missing');}
});
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;
  try{
    browser=await webkit.launch({headless:true});
    const context=await browser.newContext({...devices['iPhone 13'],serviceWorkers:'block',reducedMotion:'reduce',timezoneId:'Asia/Jerusalem'});
    const page=await context.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(String(e)));
    await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
    await page.clock.install({time:new Date('2026-11-26T14:00:00+02:00')});
    await page.goto('http://127.0.0.1:'+server.address().port+'/');
    await page.locator('#netHero').waitFor();
    if(await page.locator('#releaseNotes').isVisible())await page.locator('#closeReleaseNotes').click();
    for(const viewport of [{width:320,height:568},{width:390,height:844},{width:430,height:932}]){
      await page.setViewportSize(viewport);
      for(const theme of ['light','dark']){
        await page.evaluate(theme=>{settings.themeMode=theme;applyTheme();},theme);
        for(const tab of ['today','shifts','insights']){
          await page.locator('[data-tab="'+tab+'"]').click();
          const g=await page.evaluate(()=>{
            const app=document.getElementById('appRoot'),nav=document.querySelector('.bottom-nav');
            const a=app.getBoundingClientRect(),r=nav.getBoundingClientRect(),m=document.getElementById('appScroll').getBoundingClientRect(),p=document.getElementById('viewportProbe').getBoundingClientRect();
            const x=(r.left+r.right)/2;
            return {appBottom:a.bottom,navTop:r.top,navBottom:r.bottom,h:r.height,w:r.width,scrollBottom:m.bottom,fixedBottom:p.bottom,
              safeGap:a.bottom-r.bottom,transform:getComputedStyle(app).transform,
              hit:[r.top+2,r.bottom-2].every(y=>nav.contains(document.elementFromPoint(x,y))),
              selected:nav.querySelector('.active')?.dataset.tab};
          });
          assert.ok(g.appBottom<=g.fixedBottom+1,'app never extends beyond fixed viewport');
          assert.ok(Math.abs(g.safeGap-12)<=1,'pill floats 12px above the app bottom edge (no safe-area in emulation)');
          assert.ok(g.h>=60&&g.h<=64&&Math.abs(g.w-(Math.min(viewport.width,560)-32))<=1,'floating pill dimensions with 16px side margins');
          assert.ok(Math.abs(g.scrollBottom-g.appBottom)<=1,'scroll surface fills app behind the bar');
          assert.ok(g.hit,'both edges of the bar can be hit-tested');
          assert.equal(g.transform,'none');assert.equal(g.selected,tab);
        }
      }
    }
    // Editor no longer lives under the scrolling or animated panel.
    await page.locator('[data-tab="shifts"]').click();
    await page.locator('#addEntryBtn').click();
    assert.equal(await page.locator('#entryEditorOverlay').evaluate(el=>el.parentElement.id),'appRoot');
    await page.locator('#entryNote').fill('viewport regression');
    await page.locator('#entryEditorClose').click();
    await page.locator('#entryEditorOverlay').waitFor({state:'hidden'});
    await page.locator('#settingsToggle').click();
    await page.locator('#settingsDrawer.open').waitFor();
    const g=await page.locator('#settingsDrawer').evaluate(el=>({bottom:el.getBoundingClientRect().bottom,app:document.getElementById('appRoot').getBoundingClientRect().bottom}));
    assert.ok(g.bottom<=g.app+1);
    await page.locator('#settingsClose').click();
    await page.locator('#drawerOverlay').waitFor({state:'hidden'});
    assert.deepEqual(errors,[]);
    console.log('WEBKIT_VIEWPORT_PASSED');
    await context.close();
  }finally{if(browser)await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
