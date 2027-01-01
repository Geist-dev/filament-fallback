/* Local QA: provide Playwright via NODE_PATH or normal install;
   set CHROMIUM_PATH to an installed Chromium binary. Run from repository root.
   This test only opens the local app (file://). */
'use strict';
const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {analyze}=require('../src/engine.js');
const sample=require('../examples/weekend.json');
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage'],headless:true});
  try {
    for(const width of [1440,375]){
      const context=await browser.newContext({viewport:{width,height:900},acceptDownloads:true});
      const page=await context.newPage();
      const errors=[],network=[];
      page.on('pageerror',e=>errors.push(String(e)));page.on('request',req=>{if(/^https?:/.test(req.url()))network.push(req.url());});
      await page.goto(pathToFileURL(path.resolve('index.html')).href);
      await page.locator('#results:not([hidden])').waitFor();
      assert.equal(await page.locator('#nominal').innerText(),'Fits');
      assert.equal(await page.locator('#low').innerText(),'Does not fit');
      assert.equal(await page.locator('#margins button').count(),4);
      assert.match(await page.locator('#margins button').nth(2).innerText(),/Fixed 20 g · replan 40 g/);
      assert.ok(await page.locator('#show-low').isDisabled());
      if(width===1440){
        await page.locator('#results').screenshot({path:'/tmp/filament-fallback-results.png'});
        await page.screenshot({path:'/tmp/filament-fallback-hero.png'});
      }else{
        await page.locator('#results').screenshot({path:'/tmp/filament-fallback-mobile.png'});
      }
      await page.locator('#margins button').nth(2).press('Enter');
      assert.match(await page.locator('#plan-title').innerText(),/C · graphite · 40 g proven loss/);
      assert.match(await page.locator('#plan .spool-card').nth(2).innerText(),/0 g assigned \/ 0 g usable/);
      // Actual downloaded JSON equals the independent public engine invocation.
      const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#export-report').click()]);
      const data=JSON.parse(await fs.readFile(await download.path(),'utf8'));
      assert.deepEqual(data,analyze(sample));
      // Mutate all uncertainties, check stale data is not displayed, and re-run.
      const losses=page.locator('#spool-rows [data-key=uncertainty]');
      for(let i=0;i<await losses.count();i++)await losses.nth(i).fill('0');
      assert.ok(await page.locator('#results').isHidden());
      await page.locator('#calculate').press('Enter');
      assert.equal(await page.locator('#low').innerText(),'Fits');
      await page.locator('#show-low').click();
      assert.equal(await page.locator('#plan-title').innerText(),'All-low allocation');
      // Blank/invalid mass cannot silently turn into zero.
      await page.locator('#spool-rows [data-key=net]').first().fill('');
      await page.locator('#calculate').click();
      assert.match(await page.locator('#error').innerText(),/whole grams/);
      assert.ok(await page.locator('#results').isHidden());
      await page.locator('#reset').click();
      // Add and remove real rows, then verify import sanitizes rendering.
      await page.locator('#add-job').click();assert.equal(await page.locator('#job-rows tr').count(),8);
      await page.locator('#job-rows tr').last().locator('button').click();assert.equal(await page.locator('#job-rows tr').count(),7);
      const injected=structuredClone(sample);injected.spools[0].id='<img src=x onerror=alert(1)>';
      await page.locator('#import-scenario').setInputFiles({name:'scenario.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(injected))});
      await page.locator('#results:not([hidden])').waitFor();
      assert.match(await page.locator('#margins button').first().innerText(),/<img src=x onerror=alert\(1\)>/);
      assert.equal(await page.locator('#margins img').count(),0);
      const [scenarioDownload]=await Promise.all([page.waitForEvent('download'),page.locator('#export-scenario').click()]);
      assert.deepEqual(JSON.parse(await fs.readFile(await scenarioDownload.path(),'utf8')),injected);
      await page.locator('#import-scenario').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('bad')});
      await page.locator('#error:not([hidden])').waitFor();assert.ok(await page.locator('#results').isHidden());
      await page.locator('#reset').click();
      assert.equal(await page.locator('#low').innerText(),'Does not fit');
      const geometry=await page.evaluate(()=>({w:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,
        local:localStorage.length,session:sessionStorage.length,tables:[...document.querySelectorAll('.table-wrap')].map(e=>[e.clientWidth,e.scrollWidth])}));
      assert.equal(geometry.scroll,geometry.w);assert.equal(geometry.local,0);assert.equal(geometry.session,0);
      assert.ok(geometry.tables.every(([w,s])=>s<=w+1));
      assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
      console.log(width+'px: plan controls, uncertainty, stale result, validation, import/export, inert text, no network/errors/overflow',geometry);
      await context.close();
    }
    console.log('Chromium '+browser.version());
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
