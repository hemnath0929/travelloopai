/* Run Vite on 127.0.0.1:5173 in frontend first. No live credentials or services.
   Requires Playwright and local Chromium. Uses real planner via a Python process
   and an isolated in-memory expense API double to test the UI behavior only. */
const { chromium }=require('playwright');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:412,height:915},deviceScaleFactor:1,isMobile:true,hasTouch:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const rows=[];
 await page.route('**/qa-api/**',async route=>{
   const req=route.request(),path=new URL(req.url()).pathname;
   if(path.endsWith('/planner/day')){
      const output=execFileSync(process.env.PYTHON||'python',['-c','import json,sys; from backend.planner import DayPlan,plan_day; print(json.dumps(plan_day(DayPlan.model_validate_json(sys.stdin.read()))))'],{input:req.postData(),encoding:'utf8'});
      return route.fulfill({status:200,contentType:'application/json',body:output});
   }
   if(req.method()==='POST'){const body=req.postDataJSON();if(!rows.some(x=>x.client_id===body.client_id))rows.push({...body,id:rows.length+1});}
   if(req.method()==='DELETE'){const id=Number(path.split('/').pop());const i=rows.findIndex(x=>x.id===id);if(i>=0)rows.splice(i,1);}
   return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(req.method()==='GET'?rows:{status:'success'})});
 });
 await page.goto('http://127.0.0.1:5173/qa/preview.html');
 await page.getByLabel('Start and return location').fill('Example hub');
 await page.getByLabel('Return by').fill('12:30');
 await page.getByLabel('Return buffer (minutes)').fill('0');
 await page.getByRole('button',{name:'+ Add stop'}).click();
 await page.getByLabel('Place name').fill('Gallery');
 await page.getByLabel('Opening status').selectOption('confirmed');
 await page.getByLabel('Closes').fill('11:00');
 await page.getByLabel('Hours source').fill('Fictional QA catalog');
 await page.getByRole('button',{name:'+ Add stop'}).click();
 await page.getByLabel('Place name').nth(1).fill('Garden');
 await page.getByLabel('Visit duration (minutes)').nth(1).fill('60');
 await page.getByLabel('Opening status').nth(1).selectOption('confirmed');
 await page.getByLabel('Opens').nth(1).fill('10:30');
 await page.getByLabel('Closes').nth(1).fill('12:30');
 await page.getByLabel('Hours source').nth(1).fill('Fictional QA catalog');
 await page.getByRole('button',{name:'+ Add stop'}).click();
 await page.getByLabel('Place name').nth(2).fill('Museum');
 await page.getByLabel('Opening status').nth(2).selectOption('closed');
 await page.getByRole('button',{name:'+ Add stop'}).click();
 await page.getByLabel('Place name').nth(3).fill('Viewpoint');
 for(const [i,from,to,min] of [[0,'Example hub','Gallery',20],[1,'Gallery','Garden',25],[2,'Garden','Example hub',20]]) {
   await page.getByRole('button',{name:'+ Add journey'}).click();
   await page.getByLabel('From',{exact:true}).nth(i).selectOption({label:from});
   await page.getByLabel('To',{exact:true}).nth(i).selectOption({label:to});
   await page.getByLabel('Travel minutes including buffer').nth(i).fill(String(min));
   await page.getByLabel('Route source').nth(i).fill('Fictional QA route table');
 }
 await page.getByLabel('Reserve a fixed meal break').check();
 await page.getByLabel('Meal location').selectOption({label:'Garden'});
 await page.getByLabel('Start',{exact:true}).nth(1).fill('11:30');
 await page.getByLabel('End',{exact:true}).fill('12:00');
 await page.getByRole('button',{name:'Check day schedule'}).click();
 await page.getByRole('heading',{name:'Feasible with supplied data'}).waitFor();
 for(const value of ['09:20–10:05','10:30–11:30','11:30–12:00','12:20','Closed on selected date','Opening hours not confirmed']) assert(await page.getByText(value,{exact:false}).count(),value);
 await page.getByRole('heading',{name:'Feasible with supplied data'}).scrollIntoViewIfNeeded();
 if(process.env.QA_SCREENSHOT_DIR)await page.locator('div[aria-live="polite"]').screenshot({path:process.env.QA_SCREENSHOT_DIR+'/TravelLoop-planner-QA.png'});
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'planner has horizontal overflow');
 await page.getByLabel('Return buffer (minutes)').fill('15');
 await page.getByRole('button',{name:'Check day schedule'}).click();
 await page.getByRole('heading',{name:'No feasible schedule'}).waitFor();
 await page.goto('http://127.0.0.1:5173/qa/preview.html?mode=expenses');
 await page.getByLabel('Amount',{exact:true}).fill('600');
 await page.getByRole('button',{name:'Record expense'}).click();
 await page.getByText('₹1,400.00',{exact:true}).waitFor();
 assert(await page.getByText('₹600.00',{exact:true}).count()>=1);
 await page.getByLabel('Currency',{exact:true}).selectOption('USD');
 await page.getByLabel('Amount',{exact:true}).fill('20');
 await page.getByRole('button',{name:'Record expense'}).click();
 await page.getByText('$20.00',{exact:true}).first().waitFor();
 await page.getByText('₹1,400.00',{exact:true}).waitFor();
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'expenses has horizontal overflow');
 if(process.env.QA_SCREENSHOT_DIR)await page.screenshot({path:process.env.QA_SCREENSHOT_DIR+'/TravelLoop-expenses-QA.png',fullPage:true});
 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('Mobile UI: real planner fixture, return-buffer rejection, actual-expense mock API, currency isolation, no overflow or page errors passed.');
})().catch(e=>{console.error(e);process.exit(1);});
