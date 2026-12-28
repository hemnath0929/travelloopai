/* Run Vite on 127.0.0.1:5173 in frontend first. No live credentials or services.
   Requires Playwright and local Chromium. Uses real planner via a Python process
   and an isolated in-memory expense API double to test the UI behavior only. */
const { chromium }=require('playwright');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||chromium.executablePath(),headless:true,args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:412,height:915},deviceScaleFactor:1,isMobile:true,hasTouch:true});
 await page.addInitScript(()=>{Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.__copiedSchedule=text;}}});});
 const errors=[];page.on('pageerror',e=>errors.push(e.stack||e.message));
 const rows=[]; const savedDays=new Map(); let failPlaces=false; let matrixCalls=0; let weatherCalls=0; let weatherFail=true; let lateWeather=false; let aiCalls=0; let aiSuccess=false; let aiWrites=0;
 await page.route('**/*',route=>{const u=new URL(route.request().url());return ['127.0.0.1','localhost'].includes(u.hostname)?route.continue():route.abort();});
 await page.route('**/qa-api/**',async route=>{
   const req=route.request(),path=new URL(req.url()).pathname;
   if(path.endsWith('/weather')){
     weatherCalls++;
     const upstream=new URL(new URL(req.url()).searchParams.get('upstream'));
     if(weatherFail)return route.fulfill({status:503,contentType:'application/json',body:'{}'});
     if(upstream.hostname==='geocoding-api.open-meteo.com'){
       const name=upstream.searchParams.get('name');
       return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({results:[{name,admin1:'Fixture region',country:'Fixture country',latitude:name==='Fixture Town'?10:11,longitude:20}]})});
     }
     if(lateWeather&&upstream.searchParams.get('latitude')==='10')await new Promise(r=>setTimeout(r,1200));
     const temp=upstream.searchParams.get('latitude')==='10'?26:11;
     return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({timezone:'Asia/Kolkata',current_weather:{time:'2026-12-28T12:00',temperature:temp,windspeed:8,weathercode:0}})});
   }
   if(path.endsWith('/generate-itinerary')){aiCalls++;return route.fulfill({status:aiSuccess?200:503,contentType:'application/json',body:JSON.stringify(aiSuccess?{status:'success',data:{itinerary:[{day:1,activities:[{time:'09:00',name:'Unsaved fixture draft',cost:0}]}],budget:[],checklist:[]}}:{})});}
   if(path.endsWith('/trips/1')&&req.method()==='PUT'){aiWrites++;return route.fulfill({status:503,contentType:'application/json',body:'{}'});}
   if(path.endsWith('/trips/1')&&req.method()==='GET'){
     return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({id:1,title:'Fictional blank trip',cities:'Fixture Town',start_date:'2027-01-01',end_date:'2027-01-02',itinerary:[],budget:[],checklist:[],currency_code:'INR'})});
   }
   if(path.endsWith('/places')){
     const fixture={location:{label:'Fixture Town, Test Country',lat:10,lng:20},places:[{id:'one',name:'Gallery',address:'Test address',lat:10.01,lng:20.01},{id:'two',name:'Garden',address:'Test address',lat:10.02,lng:20.02}]};
     return route.fulfill({status:failPlaces?503:200,contentType:'application/json',body:JSON.stringify(failPlaces?{detail:'Unavailable'}:fixture)});
   }
   if(path.endsWith('/route')){
     const body=req.postDataJSON();assert.equal(body.points.length,2);assert.equal(body.mode,'walk');
     return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({distance_m:2400,duration_seconds:540,geometry:{type:'LineString',coordinates:[[20.01,10.01],[20.02,10.02]]}})});
   }
   if(path.endsWith('/route-matrix')){
      matrixCalls++;
      const body=req.postDataJSON(),points=body.points;
      assert.equal(points.length,3);
      const legs=[],missing=[];
      for(let i=0;i<3;i++)for(let j=0;j<3;j++)if(i!==j){
        const pair={start:points[i].id,end:points[j].id};
        if(i===2&&j===0){missing.push(pair);continue;}
        const seconds=i===1&&j===2?780:i===2&&j===1?1260:601;
        legs.push({...pair,minutes:Math.ceil(seconds/60)+body.buffer_minutes,source:'Geoapify route matrix estimate',checked_on:'2026-01-01',matrix_evidence:{provider:'Geoapify',mode:body.mode,retrieved_at:'2026-01-01T12:00:00Z',duration_seconds:seconds,distance_m:2000,buffer_minutes:body.buffer_minutes,from_point:{lat:points[i].lat,lng:points[i].lng},to_point:{lat:points[j].lat,lng:points[j].lng}}});
      }
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({legs,missing,baseline_credits:9})});
   }
   if(path.includes('/day-plans/')){
      if(req.method()==='PUT'){
        const body=req.postDataJSON();
        const output=execFileSync(process.env.PYTHON||'python',['-c','import json,sys; from backend.planner import SavedDayPlan,plan_day; p=SavedDayPlan.model_validate_json(sys.stdin.read()); print(json.dumps({"saved":p.model_dump(mode="json"),"result":plan_day(p.plan)}))'],{input:req.postData(),encoding:'utf8'});
        savedDays.set(path,JSON.parse(output));
      }
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(savedDays.get(path)||{saved:null})});
   }
   if(path.endsWith('/planner/dated-day')){
      const output=execFileSync(process.env.PYTHON||'python',['-c','import json,sys; from backend.planner import DatedDayPlan,plan_day; print(json.dumps(plan_day(DatedDayPlan.model_validate_json(sys.stdin.read()))))'],{input:req.postData(),encoding:'utf8'});
      return route.fulfill({status:200,contentType:'application/json',body:output});
   }
   if(req.method()==='POST'){const body=req.postDataJSON();if(!rows.some(x=>x.client_id===body.client_id))rows.push({...body,id:rows.length+1});}
   if(req.method()==='DELETE'){const id=Number(path.split('/').pop());const i=rows.findIndex(x=>x.id===id);if(i>=0)rows.splice(i,1);}
   return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(req.method()==='GET'?rows:{status:'success'})});
 });
 // Creating a trip must not send typed destinations to a weather provider.
 const externalWeatherRequests=[];
 page.on('request', req=>{if(/open-meteo\.com/.test(req.url()))externalWeatherRequests.push(req.url());});
 await page.goto('http://127.0.0.1:5173/qa/preview.html?mode=create');
 assert.equal(await page.locator('input[name="origin"]').inputValue(),'');
 await page.getByLabel('Trip preferences').fill('3 days in Ooty, mostly parks');
 await page.getByRole('button',{name:'Suggest destination'}).click();
 assert.equal(await page.locator('input[name="cities"]').inputValue(),'Ooty');
 assert.equal(await page.locator('input[name="start_date"]').inputValue(),'');
 assert.equal(await page.locator('input[name="origin"]').inputValue(),'');
 await page.locator('input[name="cities"]').fill('Udhagamandalam');
 await page.waitForTimeout(1500);
 assert.equal(externalWeatherRequests.length,0,'no automatic weather or geocoding requests');
 assert.equal(await page.getByRole('button',{name:'Create trip'}).count(),1);
 await page.goto('http://127.0.0.1:5173/qa/preview.html');
 await page.getByLabel('Destination timezone (IANA)').fill('Asia/Kolkata');
 await page.getByLabel('Start and return location').fill('Example hub');
 await page.getByLabel('Return by').fill('12:30');
 await page.getByLabel('Return buffer (minutes)').fill('0');
 await page.getByRole('button',{name:'+ Add stop'}).click();
 await page.getByLabel('Place name').fill('Gallery');
 await page.getByLabel('Opening status').selectOption('confirmed');
 await page.getByLabel('Closes').fill('11:00');
 await page.getByLabel('Hours source').fill('Fictional QA catalog');
 await page.getByLabel('Hours checked on').fill('2026-01-01');
 await page.getByLabel('Last admission (if known)').fill('10:30');
 await page.getByRole('button',{name:'+ Add stop'}).click();
 await page.getByLabel('Place name').nth(1).fill('Garden');
 await page.getByLabel('Visit duration (minutes)').nth(1).fill('60');
 await page.getByLabel('Opening status').nth(1).selectOption('confirmed');
 await page.getByLabel('Opens').nth(1).fill('10:30');
 await page.getByLabel('Closes').nth(1).fill('12:30');
 await page.getByLabel('Hours source').nth(1).fill('Fictional QA catalog');
 await page.getByLabel('Hours checked on').nth(1).fill('2026-01-01');
 await page.getByRole('button',{name:'+ Add stop'}).click();
 await page.getByLabel('Place name').nth(2).fill('Museum');
 await page.getByLabel('Opening status').nth(2).selectOption('closed');
 await page.getByLabel('Hours source').nth(2).fill('Fictional closure notice');
 await page.getByLabel('Hours checked on').nth(2).fill('2026-01-01');
 await page.getByRole('button',{name:'+ Add stop'}).click();
 await page.getByLabel('Place name').nth(3).fill('Viewpoint');
 for(const [i,from,to,min] of [[0,'Example hub','Gallery',20],[1,'Gallery','Garden',25],[2,'Garden','Example hub',20]]) {
   await page.getByRole('button',{name:'+ Add journey'}).click();
   await page.getByLabel('From',{exact:true}).nth(i).selectOption({label:from});
   await page.getByLabel('To',{exact:true}).nth(i).selectOption({label:to});
   await page.getByLabel('Travel minutes including buffer').nth(i).fill(String(min));
   await page.getByLabel('Route source').nth(i).fill('Fictional QA route table');
   await page.getByLabel('Route checked on').nth(i).fill('2026-01-01');
 }
 await page.getByLabel('Reserve a fixed meal break').check();
 await page.getByLabel('Meal location').selectOption({label:'Garden'});
 await page.getByLabel('Start',{exact:true}).nth(1).fill('11:30');
 await page.getByLabel('End',{exact:true}).fill('12:00');
 await page.getByRole('button',{name:'Check day schedule'}).click();
 await page.getByRole('heading',{name:'Partial schedule: some stops fit'}).waitFor();
 for(const value of ['09:20–10:05','10:30–11:30','11:30–12:00','12:20','Closed on selected date','Opening hours not confirmed']) assert(await page.getByText(value,{exact:false}).count(),value);
 await page.getByRole('button',{name:'Copy schedule'}).click();
 const copied=await page.evaluate(()=>window.__copiedSchedule);
 for(const text of ['Partial schedule: some stops fit','Not included:','Museum: Closed on selected date','Viewpoint: Opening hours not confirmed','Garden: last admission unknown; check before travel.'])assert(copied.includes(text),text);
 await page.getByLabel('Completed Gallery').check();
 await page.getByRole('button',{name:'Save day & progress'}).click();
 await page.getByText('Day plan and progress saved.').waitFor();
 await page.getByLabel('Trip date').fill('2027-01-02');
 await page.getByRole('button',{name:'Load saved day'}).click();
 await page.getByText('No saved plan for this date.').waitFor();
 await page.getByLabel('Trip date').fill('2027-01-01');
 await page.getByRole('button',{name:'Load saved day'}).click();
 await page.getByText('Saved plan loaded.').waitFor();
 assert(await page.getByLabel('Completed Gallery').isChecked());
 await page.getByRole('heading',{name:'Partial schedule: some stops fit'}).scrollIntoViewIfNeeded();
 if(process.env.QA_SCREENSHOT_DIR)await page.locator('div[aria-live="polite"]').screenshot({path:process.env.QA_SCREENSHOT_DIR+'/TravelLoop-planner-QA.png'});
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'planner has horizontal overflow');
 await page.getByLabel('Return buffer (minutes)').fill('15');
 await page.getByRole('button',{name:'Check day schedule'}).click();
 await page.getByRole('heading',{name:'No feasible schedule'}).waitFor().catch(async e=>{console.log('Planner fixture result headings:',await page.getByRole('heading').allTextContents());throw e;});
 // Existing date plan is still in the form; remove return buffer conflict.
 await page.getByLabel('Return buffer (minutes)').fill('0');
 await page.getByText('Import route estimates (optional)',{exact:true}).click();
 for (const [name,lat,lng] of [['Example hub','10','20'],['Gallery','10.01','20.01'],['Garden','10.02','20.02']]){
   await page.getByLabel(name+' latitude').fill(lat);
   await page.getByLabel(name+' longitude').fill(lng);
 }
 await page.getByLabel('Import travel mode').selectOption('walk');
 await page.getByLabel('Extra minutes per journey').fill('2');
 assert.equal(matrixCalls,0,'never auto import while editing');
 await page.getByRole('button',{name:'Import route estimates',exact:true}).click();
 await page.getByText(/new legs imported; .*existing legs kept/).waitFor();
 assert.equal(matrixCalls,1);
 assert(await page.getByText(/Unavailable: Garden → Example hub/).count());
 assert(await page.getByText('Imported estimate',{exact:true}).count()===3);
 assert.equal(await page.getByLabel('Travel minutes including buffer').first().inputValue(),'20','manual leg retained');
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'route import has horizontal overflow');
 if(process.env.QA_SCREENSHOT_DIR)await page.locator('details').screenshot({path:process.env.QA_SCREENSHOT_DIR+'/TravelLoop-route-import-QA.png'});
 await page.getByRole('button',{name:'Check day schedule'}).click();
 await page.getByRole('heading',{name:'Partial schedule: some stops fit'}).waitFor();
 await page.getByRole('button',{name:'Save day & progress'}).click();
 await page.getByText('Day plan and progress saved.').waitFor();
 await page.getByRole('button',{name:'Load saved day'}).click();
 await page.getByText('Saved plan loaded.').waitFor();
 assert(await page.getByText('Imported estimate',{exact:true}).count()===3);
 assert.equal(matrixCalls,1,'save/load must not requery provider');
 // No return leg: the solver's empty baseline must not read as a trip.
 await page.goto('http://127.0.0.1:5173/qa/preview.html');
 await page.getByLabel('Destination timezone (IANA)').fill('Asia/Kolkata');
 await page.getByLabel('Start and return location').fill('Example hub');
 await page.getByLabel('Return by').fill('12:00');
 await page.getByRole('button',{name:'+ Add stop'}).click();
 await page.getByLabel('Place name').fill('Gallery');
 await page.getByLabel('Visit duration (minutes)').fill('30');
 await page.getByLabel('Opening status').selectOption('confirmed');
 await page.getByLabel('Closes').fill('12:00');
 await page.getByLabel('Hours source').fill('Fictional QA catalog');
 await page.getByLabel('Hours checked on').fill('2026-01-01');
 await page.getByRole('button',{name:'+ Add journey'}).click();
 await page.getByLabel('Travel minutes including buffer').first().fill('20');
 await page.getByLabel('Route source').first().fill('Fictional QA route table');
 await page.getByLabel('Route checked on').first().fill('2026-01-01');
 await page.getByRole('button',{name:'Check day schedule'}).click();
 await page.getByRole('heading',{name:'No requested stops fit'}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Copy schedule'}).count(),0);
 assert.equal(await page.getByRole('button',{name:'Save day & progress'}).count(),0);
 assert(await page.getByText('Confirmed routes and time windows cannot fit this stop into the selected plan').count());
 assert.equal(await page.getByText(/Return to Example hub:/).count(),0);
 if(process.env.QA_SCREENSHOT_DIR)await page.getByRole('heading',{name:'No requested stops fit'}).locator('..').screenshot({path:process.env.QA_SCREENSHOT_DIR+'/TravelLoop-no-stops-QA.png'});
 await page.getByLabel('Reserve a fixed meal break').check();
 await page.getByLabel('Start',{exact:true}).nth(1).fill('10:00');
 await page.getByLabel('End',{exact:true}).nth(0).fill('10:30');
 await page.getByRole('button',{name:'Check day schedule'}).click();
 await page.getByRole('heading',{name:'Meal break fits; no requested stops fit'}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Save day & progress'}).count(),0);
 await page.getByLabel('Reserve a fixed meal break').uncheck();
 await page.getByRole('button',{name:'+ Add journey'}).click();
 await page.getByLabel('From',{exact:true}).nth(1).selectOption({label:'Gallery'});
 await page.getByLabel('To',{exact:true}).nth(1).selectOption({label:'Example hub'});
 await page.getByLabel('Travel minutes including buffer').nth(1).fill('20');
 await page.getByLabel('Route source').nth(1).fill('Fictional QA route table');
 await page.getByLabel('Route checked on').nth(1).fill('2026-01-01');
 await page.getByRole('button',{name:'Check day schedule'}).click();
 await page.getByRole('heading',{name:'Feasible with supplied data'}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Save day & progress'}).count(),1);
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'empty/complete day result has horizontal overflow');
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
 await page.goto('http://127.0.0.1:5173/qa/preview.html?mode=map');
 await page.getByRole('button',{name:'Find places'}).click();
 await page.getByText('Fixture Town, Test Country',{exact:true}).waitFor();
 assert(await page.getByText('Hours and price: unconfirmed').count()===2);
 await page.getByRole('button',{name:'Select',exact:true}).first().click();
 await page.getByRole('button',{name:'Select',exact:true}).first().click();
 await page.getByLabel('Travel mode').selectOption('walk');
 await page.getByRole('button',{name:'Calculate route'}).click();
 await page.getByText('2.4 km · 9 min estimated',{exact:true}).waitFor();
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'map has horizontal overflow');
 if(process.env.QA_SCREENSHOT_DIR)await page.screenshot({path:process.env.QA_SCREENSHOT_DIR+'/TravelLoop-map-QA.png',fullPage:true});
 // A new search can remove a map while the previous zoom would still
 // be in flight. Exercise successful replacement and failed re-search.
 for(let i=0;i<3;i++){
   await page.locator('.leaflet-control-zoom-in').click();
   await page.getByRole('button',{name:'Find places'}).click();
   await page.getByText('Fixture Town, Test Country',{exact:true}).waitFor();
 }
 await page.locator('.leaflet-control-zoom-out').click();
 failPlaces=true;
 await page.getByRole('button',{name:'Find places'}).click();
 await page.getByRole('alert').waitFor();
 assert(await page.getByText('Hours and price: unconfirmed').count()===0,'stale map markers cleared');
 // Leaflet's prior zoom-transition fallback timer was 250 ms.
 await page.waitForTimeout(350);
 assert.deepEqual(errors,[],'map lifecycle emitted page errors');
 // Opening a blank trip never sends its data to AI automatically.
 failPlaces=false;
 await page.goto('http://127.0.0.1:5173/qa/preview.html?mode=trip');
 await page.getByRole('heading',{name:'Fictional blank trip'}).waitFor();
 await page.getByRole('heading',{name:'No itinerary draft yet'}).waitFor();
 await page.getByRole('button',{name:'Explore places',exact:true}).click();
 await page.getByRole('button',{name:'Find places'}).click();
 await page.getByText('Gallery',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Select',exact:true}).first().click();
 await page.getByRole('button',{name:'Plan selected places (1)',exact:true}).click();
 await page.getByRole('button',{name:'Add to this day'}).click();
 // A prior saved fixture on the selected day is preserved until explicitly loaded.
 await page.getByText('Load your saved day first, then add the selected places.').waitFor();
 await page.getByRole('button',{name:'Load saved day'}).click();
 await page.getByText('Saved plan loaded.').waitFor();
 // Existing fixture named Gallery should not duplicate when selected from map.
 await page.getByRole('button',{name:'Add to this day'}).click();
 await page.getByText('These places are already in your plan.').waitFor();
 await page.getByRole('button',{name:'map',exact:true}).click();
 await page.getByRole('button',{name:'Find places'}).click();
 await page.getByText('Garden',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Select',exact:true}).nth(1).click();
 await page.getByRole('button',{name:'Plan selected places (1)',exact:true}).click();
 await page.getByLabel('Trip date').fill('2027-01-02');
 await page.getByRole('button',{name:'Add to this day'}).click();
 await page.getByText('1 places added to draft. Confirm their opening hours before checking the schedule.').waitFor();
 assert.equal(await page.getByLabel('Place name').inputValue(),'Garden');
 assert.equal(await page.getByLabel('Opening status').inputValue(),'unknown');
 assert.equal(await page.getByRole('button',{name:'Save day & progress'}).count(),0);

 await page.getByRole('button',{name:'itinerary',exact:true}).click();

 await page.getByText('More trip tools',{exact:true}).click();
 await page.getByRole('button',{name:'checklist',exact:true}).click();
 await page.getByText('Weather unavailable: service not configured.').waitFor();
 assert.equal(aiCalls,0);
 assert.equal(weatherCalls,0);
 await page.getByRole('button',{name:'Generate AI draft'}).click();
 await page.getByText('AI draft unavailable. Your existing itinerary and budget have not been changed.').waitFor();
 assert.equal(aiCalls,1);
 assert.equal(aiWrites,0);
 aiSuccess=true;
 await page.getByRole('button',{name:'Generate AI draft'}).click();
 await page.getByText('AI draft unavailable. Your existing itinerary and budget have not been changed.').waitFor();
 assert.equal(aiCalls,2);
 assert.equal(aiWrites,1);
 await page.getByRole('button',{name:'itinerary',exact:true}).click();
 assert.equal(await page.getByText('Unsaved fixture draft',{exact:true}).count(),0);
 // Weather failures must not display invented numbers; no automatic calls.
 await page.goto('http://127.0.0.1:5173/qa/preview.html?mode=weather');
 await page.getByRole('button',{name:'Check current weather'}).click();
 await page.getByText('Weather unavailable. No weather estimates or packing advice are shown.').waitFor();
 assert.equal(await page.getByText(/26°C/).count(),0);
 assert.equal(weatherCalls,1);
 weatherFail=false;lateWeather=true;
 await Promise.all([page.waitForRequest(req=>new URL(req.url()).searchParams.get('upstream')?.includes('latitude=10&')),page.getByRole('button',{name:'Check current weather'}).click()]);
 await page.getByRole('button',{name:'Switch destination'}).click();
 await page.getByRole('button',{name:'Check current weather'}).click();
 await page.getByText('Other Town, Fixture region, Fixture country',{exact:true}).waitFor();
 await page.getByText('11°C · Clear',{exact:true}).waitFor();
 await page.waitForTimeout(1400);
 assert.equal(await page.getByText(/26°C/).count(),0,'late previous city must not overwrite current data');
 assert(await page.getByText(/not a forecast for your travel dates/).count());
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'weather card has horizontal overflow');
 await page.goto('http://127.0.0.1:5173/');
 await page.getByRole('heading',{name:'Plan the trip. Enjoy the journey.'}).waitFor();
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'landing page has horizontal overflow');
 await page.getByRole('link',{name:'Start planning'}).click();
 await page.waitForURL('http://127.0.0.1:5173/login');
 await page.getByRole('button',{name:'Sign In',exact:true}).waitFor();
 await page.goto('http://127.0.0.1:5173/trip/123');
 await page.waitForURL('http://127.0.0.1:5173/login');
 await page.getByRole('button',{name:/sign in|log in|login/i}).or(page.getByText(/sign in|log in|login/i)).first().waitFor({state:'visible'});
 assert.deepEqual(errors,[]);
 await browser.close();
 console.log('Mobile UI: date-specific planner, saved progress and load isolation, route matrix import, return-buffer rejection, actual expense and currency isolation, provider map, current weather failure/stale-response and explicit AI draft safety fixtures passed; no overflow or page errors.');
})().catch(e=>{console.error(e);process.exit(1);});
