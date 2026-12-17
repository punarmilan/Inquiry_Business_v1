const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('../../website/admin-frontend/node_modules/@playwright/test');
const root=path.resolve(__dirname,'../..'),out=path.join(root,'artifacts/phase12-step10');
async function main(){
 fs.mkdirSync(out,{recursive:true});
 const installed=path.join(process.env.LOCALAPPDATA||'','ms-playwright/chromium-1234/chrome-win64/chrome.exe');
 const browser=await chromium.launch({headless:true,...(fs.existsSync(installed)?{executablePath:installed}:{})});
 const results=[];
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1600},reducedMotion:'reduce'});context.setDefaultTimeout(10000);
  await context.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
  const grafUser=process.env.MONITORING_GRAFANA_USER||JSON.parse(fs.readFileSync(path.join(root,'tmp/phase12-step10/private/datasources.yml'),'utf8')).datasources[0].basicAuthUser;
  const login=await context.request.post('http://127.0.0.1:3005/login',{data:{user:grafUser,password:fs.readFileSync(path.join(root,'tmp/phase12-step10/private/grafana-password'),'utf8').trim()},timeout:10000});assert.equal(login.status(),200);
  const page=await context.newPage();let errors=0;page.on('pageerror',()=>errors++);
  for(const slug of ['system','backend','database','redis','docker','socket','capacity']){
   const response=await page.goto('http://127.0.0.1:3005/d/inquiry-'+slug+'?from=now-30m&to=now&refresh=5s&kiosk',{waitUntil:'domcontentloaded',timeout:15000});assert.ok(response.ok());
   const dashboard=JSON.parse(fs.readFileSync(path.join(root,'monitoring/grafana/dashboards',slug+'.json')));
   await page.getByText(dashboard.panels[0].title,{exact:false}).first().waitFor({state:'visible'});
   await page.waitForTimeout(1800);const file=path.join(out,slug+'.png');await page.screenshot({path:file,fullPage:false});results.push({dashboard:slug,file:path.relative(root,file).replaceAll('\\','/'),bytes:fs.statSync(file).size});
  }
  fs.writeFileSync(path.join(root,'tmp/phase12-step10/dashboard-screenshots.json'),JSON.stringify({at:new Date().toISOString(),scope:'Actual local Grafana; unavailable application series honestly show No data',browserErrors:errors,screenshots:results},null,2));console.log('Captured '+results.length+' real Grafana dashboards; browser errors: '+errors);
 }finally{await browser.close();}
}
main().catch(e=>{console.error('Dashboard capture failed: '+e.name);process.exitCode=1;});
