import { useState } from 'react';
import { apiCall } from '../services/api';
const minutes = value => {const [h,m]=String(value).split(':').map(Number);return h*60+m;};
const clock = n => String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
const fieldClass='w-full block border border-gray-200 rounded-lg px-3 py-2 bg-white';
function Field({label,children}) {return <label className="text-sm text-gray-700 font-medium">{label}{children}</label>;}
export default function DayPlanner({ request = apiCall, trip, mapDraftStops=[], onMapDraftUsed }) {
  const [selected,setSelected]=useState(trip?.start_date||'');
  const [day,setDay]=useState({start:'09:00',end:'18:00',hub:'',return_buffer:15,timezone:''});
  const [completed,setCompleted]=useState([]),[notice,setNotice]=useState('');
  const [snapshot,setSnapshot]=useState(null);
  const [loadedDate,setLoadedDate]=useState(null);
  const [coords,setCoords]=useState({}),[matrixMode,setMatrixMode]=useState('drive'),[matrixBuffer,setMatrixBuffer]=useState(5),[matrixNotice,setMatrixNotice]=useState('');
  const baseMeal={enabled:false,location:'hub',start:'12:00',end:'12:30'};
  const [stops,setStops]=useState([]),[legs,setLegs]=useState([]);
  const [meal,setMeal]=useState({enabled:false,location:'hub',start:'12:00',end:'12:30'});
  const [result,setResult]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const invalidate=fn=>{setResult(null);setSnapshot(null);setNotice('');setError('');fn();};
  const updateDay=e=>invalidate(()=>{setDay({...day,[e.target.name]:e.target.value});if(e.target.name==='hub'){setCoords(c=>({...c,hub:{}}));setLegs(ls=>ls.filter(l=>!l.matrix_evidence||!(l.start==='hub'||l.end==='hub')));}});
  const addStop=()=>invalidate(()=>setStops(s=>[...s,{id:crypto.randomUUID(),name:'',duration:45,availability:'unknown',opens:'09:00',closes:'17:00',source:'',last_admission:'',checked_on:''}]));
  const changeStop=(id,key,value)=>invalidate(()=>{setStops(s=>s.map(x=>x.id===id?{...x,[key]:value}:x));if(key==='name'){setCoords(c=>({...c,[id]:{}}));setLegs(ls=>ls.filter(l=>!l.matrix_evidence||(l.start!==id&&l.end!==id)));setCompleted(c=>c.filter(x=>x!==id));}});
  const removeStop=(id)=>invalidate(()=>{setStops(s=>s.filter(x=>x.id!==id));setLegs(l=>l.filter(x=>x.start!==id&&x.end!==id));if(meal.location===id)setMeal({...meal,location:'hub'});});
  const locations=[{id:'hub',name:day.hub || 'Start / return hub'},...stops.map((x,i)=>({...x,name:x.name||'Stop '+(i+1)}))];
  const locationOptions=locations.map(x=><option key={x.id} value={x.id}>{x.name}</option>);
  const addLeg=()=>invalidate(()=>setLegs(l=>[...l,{id:crypto.randomUUID(),start:'hub',end:stops[0]?.id||'',minutes:15,source:'',checked_on:''}]));
  const changeLeg=(id,key,value)=>invalidate(()=>setLegs(l=>l.map(x=>x.id===id?{...x,...(x.matrix_evidence?{source:"",checked_on:""}:{}),[key]:value,matrix_evidence:null}:x)));
  const switchDate=value=>invalidate(()=>{setSelected(value);setLoadedDate(null);setStops([]);setLegs([]);setMeal(baseMeal);setCompleted([]);setCoords({});setMatrixNotice('');});
  const matrixLocations=locations.filter(x=>x.id==='hub'||x.availability==='confirmed');
  const importMatrix=async()=>{
    setMatrixNotice('');setError('');
    const points=matrixLocations.map(x=>({id:x.id,lat:Number(coords[x.id]?.lat),lng:Number(coords[x.id]?.lng)}));
    if(matrixLocations.length<2||matrixLocations.length>3||matrixLocations.some(x=>!String(coords[x.id]?.lat??'').trim()||!String(coords[x.id]?.lng??'').trim())||points.some(x=>!Number.isFinite(x.lat)||!Number.isFinite(x.lng)||Math.abs(x.lat)>90||Math.abs(x.lng)>180)){
      setMatrixNotice('Enter distinct latitude and longitude for the hub and one or two confirmed stops.');return;
    }
    if(!Number.isInteger(Number(matrixBuffer))||Number(matrixBuffer)<0||Number(matrixBuffer)>60||String(matrixBuffer).trim()===''){
      setMatrixNotice('Buffer must be a whole number from 0 to 60 minutes.');return;
    }
    const samePoint=(a,b)=>a.lat===b.lat&&a.lng===b.lng;
    if(legs.some(l=>l.matrix_evidence&&((points.some(p=>p.id===l.start&&!samePoint(p,l.matrix_evidence.from_point)))||(points.some(p=>p.id===l.end&&!samePoint(p,l.matrix_evidence.to_point)))))){
      setMatrixNotice('Coordinates disagree with previously imported legs. Remove those imported legs before changing coordinates.');return;
    }
    setBusy(true);
    try{
      const data=await request('/route-matrix',{method:'POST',body:JSON.stringify({points,mode:matrixMode,buffer_minutes:Number(matrixBuffer)})});
      const fresh=data.legs.filter(l=>!legs.some(old=>old.start===l.start&&old.end===l.end));
      if(fresh.length)invalidate(()=>setLegs(v=>[...v,...fresh.map(l=>({...l,id:crypto.randomUUID()}))]));
      const missing=data.missing.map(l=>matrixLocations.find(x=>x.id===l.start)?.name+' → '+matrixLocations.find(x=>x.id===l.end)?.name);
      setMatrixNotice(fresh.length+' new legs imported; '+(data.legs.length-fresh.length)+' existing legs kept.'+(missing.length?' Unavailable: '+missing.join('; ')+'.':''));
    }catch{setMatrixNotice('Route import unavailable. Existing manual legs are unchanged.');}
    finally{setBusy(false);}
  };
  const endpoint=()=>'/trips/'+trip.id+'/day-plans/'+selected;
  const load=async()=>{
    setBusy(true);setError('');setNotice('');
    try{
      const data=await request(endpoint());
      if(!data.saved){setNotice('No saved plan for this date.');return;}
      const p=data.saved.plan;
      setDay({start:clock(p.start),end:clock(p.end),hub:p.hub_name,return_buffer:p.return_buffer,timezone:p.timezone});
      setStops(p.stops.map(x=>({...x,opens:x.opens==null?'09:00':clock(x.opens),closes:x.closes==null?'17:00':clock(x.closes),last_admission:x.last_admission==null?'':clock(x.last_admission),source:x.source||'',checked_on:x.checked_on||''})));
      setLegs(p.legs.map(x=>({...x,id:crypto.randomUUID()})));
      setMeal(p.meal?{enabled:true,location:p.meal.location,start:clock(p.meal.start),end:clock(p.meal.end)}:baseMeal);
      setCoords({});setMatrixNotice('');setCompleted(data.saved.completed);setSnapshot(p);setResult(data.result);setNotice('Saved plan loaded.');setLoadedDate(selected);
    }catch{setError('Could not load the saved day. Your previous edits are unchanged.');}
    finally{setBusy(false);}
  };
  const addMappedPlaces=async()=>{
    if(!mapDraftStops.length||!trip||busy)return;
    // A saved plan must be loaded before adding new stops; do not hide/replace it.
    setBusy(true);setError('');setNotice('');
    try{
      const data=await request(endpoint());
      if(data.saved&&loadedDate!==selected){setNotice('Load your saved day first, then add the selected places.');return;}
      const existing=new Set(stops.map(s=>s.name.trim().toLowerCase()));
      const candidates=[];
      for(const place of mapDraftStops){
        if(!place.name||existing.has(place.name.trim().toLowerCase()))continue;
        existing.add(place.name.trim().toLowerCase());
        candidates.push({...place,id:crypto.randomUUID()});
      }
      if(stops.length+candidates.length>7){setNotice('Only seven places fit in one day. Remove some stops or choose another date.');return;}
      if(!candidates.length){setNotice('These places are already in your plan.');onMapDraftUsed?.();return;}
      invalidate(()=>{
        setStops(s=>[...s,...candidates.map(p=>({id:p.id,name:p.name,duration:45,availability:'unknown',opens:'09:00',closes:'17:00',source:'',last_admission:'',checked_on:''}))]);
        setCoords(c=>({...c,...Object.fromEntries(candidates.map(p=>[p.id,{lat:p.lat,lng:p.lng}]))}));
      });
      setNotice(candidates.length+' places added to draft. Confirm their opening hours before checking the schedule.');
      onMapDraftUsed?.();
    }catch{setError('Could not check the saved day. Your current plan is unchanged.');}
    finally{setBusy(false);}
  };
  const save=async()=>{
    setBusy(true);setError('');setNotice('');
    try{
      const data=await request(endpoint(),{method:'PUT',body:JSON.stringify({plan:snapshot,completed})});
      setSnapshot(data.saved.plan);setCompleted(data.saved.completed);setResult(data.result);setNotice('Day plan and progress saved.');setLoadedDate(selected);
    }catch{setError('Day could not be saved. Your edits are still here.');}
    finally{setBusy(false);}
  };
  const submit=async e=>{
    e.preventDefault();setError('');setNotice('');setResult(null);setSnapshot(null);setBusy(true);
    try {
      const {hub,...rest}=day;
      const payload={
        hub:'hub',start:minutes(rest.start),end:minutes(rest.end),return_buffer:Number(rest.return_buffer),
        stops:stops.map(({id,name,duration,availability,opens,closes,source,last_admission,checked_on})=>({id,name,duration:Number(duration),availability,...(availability==='confirmed'?{opens:minutes(opens),closes:minutes(closes),last_admission:last_admission?minutes(last_admission):null}:{}),...(availability!=='unknown'?{source,checked_on:checked_on||null}:{})})),
        ...(trip?{plan_date:selected,timezone:day.timezone,hub_name:hub}:{}),
        legs:legs.map(({start,end,minutes,source,checked_on,matrix_evidence})=>({start,end,minutes:Number(minutes),source,checked_on:checked_on||null,matrix_evidence:matrix_evidence||null})),
        meal:meal.enabled?{location:meal.location,start:minutes(meal.start),end:minutes(meal.end)}:null
      };
      const data=await request(trip?'/planner/dated-day':'/planner/day',{method:'POST',body:JSON.stringify(payload)});
      if(typeof data.feasible!=='boolean'||!Array.isArray(data.timeline))throw Error('Invalid result');
      setResult(data);setSnapshot(payload);if(data.feasible)setCompleted(c=>c.filter(id=>data.timeline.some(t=>t.kind==="stop"&&t.id===id)));
    } catch (e) { setError(e.status===422?'Review date, timezone, evidence dates, hours, route legs and return buffer.':'Schedule check failed. No changes were saved.');}
    finally {setBusy(false);}
  };
  const scheduledVisits=result?.timeline.filter(s=>s.kind==='stop').length??0;
  const excludedVisits=result?.excluded?.length??0;
  const hasTimeline=Boolean(result?.feasible&&result.timeline.length);
  const resultHeading=!result?.feasible?'No feasible schedule':
    scheduledVisits?(excludedVisits?'Partial schedule: some stops fit':'Feasible with supplied data'):
    excludedVisits?(hasTimeline?'Meal break fits; no requested stops fit':'No requested stops fit'):
    hasTimeline?'Meal-only schedule':'No visits requested';
  const resultTone=!result?.feasible?'text-red-700':
    scheduledVisits&&!excludedVisits?'text-green-700':'text-amber-800';
  const copy=async()=>{
    if(!hasTimeline)return;
    const lines=[resultHeading,...(trip?[selected+' · '+day.timezone]:[]),
      ...result.timeline.map(s=>clock(s.start)+'–'+clock(s.end)+' · '+s.name)];
    lines.push('Return to '+day.hub+' at '+clock(result.return_at),'Return buffer: '+result.return_buffer+' min');
    if(excludedVisits)lines.push('Not included:',...result.excluded.map(x=>x.name+': '+x.reason));
    if(result.warnings?.length)lines.push('Verify before travel:',...result.warnings);
    lines.push('Based on supplied hours and route estimates; verify sources before travel.');
    try {await navigator.clipboard.writeText(lines.join('\n'));}catch{setError('Copy unavailable in this browser.');}
  };
  return <section className="glass p-4 sm:p-6 rounded-2xl space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-2"><h2 className="text-2xl font-bold text-gray-900">Day planner</h2><details className="text-sm text-gray-600"><summary className="cursor-pointer font-medium text-brand-700">How it works</summary><p className="mt-2 max-w-md">Enter checked opening hours and journey times. TravelLoop checks which stops fit, including a return buffer. Missing routes are not invented.</p></details></div>
    <form onSubmit={submit} className="space-y-5">
      <fieldset disabled={busy} className="space-y-3">
        <legend className="font-bold text-gray-900">1. Date & timing</legend>
        {trip&&<><div className="grid gap-2 sm:grid-cols-2"><Field label="Trip date"><input type="date" required min={trip.start_date} max={trip.end_date} value={selected} onChange={e=>switchDate(e.target.value)} className={fieldClass}/></Field><button type="button" disabled={!selected} onClick={load} className="self-end border border-brand-200 rounded-lg p-2 font-semibold text-brand-700">Load saved day</button></div><p className="text-xs text-amber-700">Switching dates clears unsaved edits.</p><Field label="Destination timezone (IANA)"><input required name="timezone" value={day.timezone} onChange={updateDay} maxLength={80} placeholder="e.g. Asia/Kolkata" className={fieldClass}/></Field></>}
        <Field label="Start and return location"><input required name="hub" value={day.hub} onChange={updateDay} maxLength={80} placeholder="Hotel, station or home" className={fieldClass}/></Field>
        <div className="grid grid-cols-2 gap-3"><Field label="Start"><input type="time" required name="start" value={day.start} onChange={updateDay} className={fieldClass}/></Field><Field label="Return by"><input type="time" required name="end" value={day.end} onChange={updateDay} className={fieldClass}/></Field></div>
        <Field label="Return buffer (minutes)"><input type="number" required min="0" max="240" name="return_buffer" value={day.return_buffer} onChange={updateDay} className={fieldClass}/></Field>
      </fieldset>
      <fieldset disabled={busy} className="space-y-3 border-t pt-4">
        <legend className="font-bold text-gray-900">2. Places to visit</legend>
        {mapDraftStops.length>0&&<div className="rounded-xl border border-brand-200 bg-brand-50 p-3 flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-semibold text-brand-800">{mapDraftStops.length} selected from map</span><button type="button" onClick={addMappedPlaces} className="bg-brand-700 rounded-lg px-3 py-2 text-sm font-semibold text-white">Add to this day</button></div>}
        {stops.map((s,i)=><div key={s.id} className="rounded-xl border p-3 space-y-3">
          <div className="flex justify-between"><b>Stop {i+1}</b><button type="button" onClick={()=>removeStop(s.id)} className="text-red-600 text-sm">Remove</button></div>
          <Field label="Place name"><input required value={s.name} onChange={e=>changeStop(s.id,'name',e.target.value)} maxLength={160} className={fieldClass}/></Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><Field label="Visit duration (minutes)"><input required min="1" max="1440" type="number" value={s.duration} onChange={e=>changeStop(s.id,'duration',e.target.value)} className={fieldClass}/></Field>
          <Field label="Opening status"><select value={s.availability} onChange={e=>changeStop(s.id,'availability',e.target.value)} className={fieldClass}><option value="unknown">Unverified</option><option value="confirmed">Checked opening hours</option><option value="closed">Closed</option></select></Field></div>
          {s.availability==='confirmed'&&<><div className="grid grid-cols-2 gap-3"><Field label="Opens"><input required type="time" value={s.opens} onChange={e=>changeStop(s.id,'opens',e.target.value)} className={fieldClass}/></Field><Field label="Closes"><input required type="time" value={s.closes} onChange={e=>changeStop(s.id,'closes',e.target.value)} className={fieldClass}/></Field></div><Field label="Last admission (if known)"><input type="time" value={s.last_admission} onChange={e=>changeStop(s.id,'last_admission',e.target.value)} className={fieldClass}/></Field></>}
          {s.availability!=='unknown'&&(trip||s.availability==='confirmed')&&<><Field label="Hours source"><input required maxLength={300} placeholder="Official site / confirmed exception" value={s.source} onChange={e=>changeStop(s.id,'source',e.target.value)} className={fieldClass}/></Field>{trip&&<Field label="Hours checked on"><input required type="date" value={s.checked_on} onChange={e=>changeStop(s.id,'checked_on',e.target.value)} className={fieldClass}/></Field>}</>}
        </div>)}
        <button type="button" disabled={stops.length>=7} onClick={addStop} className="border border-brand-200 text-brand-700 rounded-lg p-2 font-bold disabled:opacity-50">+ Add stop ({stops.length}/7)</button>
      </fieldset>
      <fieldset disabled={busy} className="space-y-3 border-t pt-4">
        <legend className="font-bold">3. Travel time</legend>
        {trip&&<details className="border border-brand-200 bg-brand-50/30 rounded-xl p-3 space-y-3"><summary className="font-semibold text-brand-700 cursor-pointer">Import route estimates (optional)</summary>
          <details className="text-xs text-gray-600"><summary className="cursor-pointer">About imported travel times</summary><p className="mt-2">Import sends checked coordinates to Geoapify, not opening hours or prices. Base credit estimate: {matrixLocations.length<=3?matrixLocations.length**2:'unavailable'}; surcharges may apply.</p></details>
          {matrixLocations.length<2||matrixLocations.length>3?<p className="text-sm">Choose one or two checked stops to import.</p>:<>
          {matrixLocations.map(x=><div key={x.id} className="space-y-1"><p className="text-sm font-semibold">{x.name}</p><div className="grid grid-cols-2 gap-2">{['lat','lng'].map((k,i)=><Field key={k} label={x.name+' '+(i?'longitude':'latitude')}><input type="number" step="any" value={coords[x.id]?.[k]??''} onChange={e=>setCoords(c=>({...c,[x.id]:{...c[x.id],[k]:e.target.value}}))} className={fieldClass}/></Field>)}</div></div>)}
          <Field label="Import travel mode"><select value={matrixMode} onChange={e=>setMatrixMode(e.target.value)} className={fieldClass}><option value="drive">Drive</option><option value="walk">Walk</option><option value="bicycle">Bicycle</option></select></Field>
          <Field label="Extra minutes per journey"><input type="number" value={matrixBuffer} onChange={e=>setMatrixBuffer(e.target.value)} className={fieldClass}/></Field>
          <button type="button" onClick={importMatrix} className="bg-brand-600 text-white rounded-lg p-2 font-semibold">Import route estimates</button></>}
          {matrixNotice&&<p role="status" className="text-sm text-gray-700">{matrixNotice}</p>}
          <p className="text-xs text-gray-500">Estimated travel time · Existing legs preserved · <a className="underline" href="https://www.geoapify.com/" target="_blank" rel="noreferrer">Geoapify</a> / <a className="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors</a>.</p>
        </details>}<details className="text-xs text-gray-600"><summary className="cursor-pointer">Which journeys do I add?</summary><p className="mt-1">Add each direction, including departure and return. Unknown journeys stay unknown.</p></details>
        {legs.map((l,i)=><div key={l.id} className="border rounded-xl p-3 space-y-3">
          <div className="flex justify-between"><b>Leg {i+1}</b><button type="button" onClick={()=>invalidate(()=>setLegs(v=>v.filter(x=>x.id!==l.id)))} className="text-red-600 text-sm">Remove</button></div>
          {l.matrix_evidence&&<div className="text-xs rounded-lg bg-brand-50 p-2"><b>Imported estimate</b> · {(l.matrix_evidence.distance_m/1000).toFixed(2)} km · {Math.ceil(l.matrix_evidence.duration_seconds/60)} min + {l.matrix_evidence.buffer_minutes} min buffer · {l.matrix_evidence.mode}<p className="break-words">{l.matrix_evidence.retrieved_at}</p><p>Edits become manual estimates.</p></div>}<div className="grid grid-cols-2 gap-3"><Field label="From"><select aria-label="From" required value={l.start} onChange={e=>changeLeg(l.id,'start',e.target.value)} className={fieldClass}>{locationOptions}</select></Field><Field label="To"><select aria-label="To" required value={l.end} onChange={e=>changeLeg(l.id,'end',e.target.value)} className={fieldClass}>{locationOptions}</select></Field></div>
          <Field label="Travel minutes including buffer"><input required type="number" min="1" max="1440" value={l.minutes} onChange={e=>changeLeg(l.id,'minutes',e.target.value)} className={fieldClass}/></Field><Field label="Route source"><input required maxLength={300} placeholder="Route estimate source and date" value={l.source} onChange={e=>changeLeg(l.id,'source',e.target.value)} className={fieldClass}/></Field>{trip&&<Field label="Route checked on"><input required type="date" value={l.checked_on} onChange={e=>changeLeg(l.id,'checked_on',e.target.value)} className={fieldClass}/></Field>}
        </div>)}
        <button type="button" disabled={!stops.length||legs.length>=56} onClick={addLeg} className="border border-brand-200 text-brand-700 rounded-lg p-2 font-bold disabled:opacity-50">+ Add journey</button>
      </fieldset>
      <fieldset disabled={busy} className="border-t pt-4 space-y-3"><legend className="font-bold">4. Meal break (optional)</legend>
        <label className="flex items-center gap-2"><input type="checkbox" checked={meal.enabled} onChange={e=>invalidate(()=>setMeal({...meal,enabled:e.target.checked}))}/> Reserve a fixed meal break</label>
        {meal.enabled&&<><Field label="Meal location"><select aria-label="Meal location" value={meal.location} onChange={e=>invalidate(()=>setMeal({...meal,location:e.target.value}))} className={fieldClass}>{locationOptions}</select></Field><div className="grid grid-cols-2 gap-3"><Field label="Start"><input type="time" required value={meal.start} onChange={e=>invalidate(()=>setMeal({...meal,start:e.target.value}))} className={fieldClass}/></Field><Field label="End"><input type="time" required value={meal.end} onChange={e=>invalidate(()=>setMeal({...meal,end:e.target.value}))} className={fieldClass}/></Field></div></>}
      </fieldset>
      <button disabled={busy||!stops.length} className="w-full bg-brand-600 text-white rounded-xl p-3 font-bold disabled:opacity-50">{busy?'Checking…':'Check day schedule'}</button>
    </form>
    {notice&&<p role="status" className="rounded-xl bg-green-50 text-green-800 p-3 text-sm">{notice}</p>}
    {error&&<p role="alert" className="rounded-xl bg-red-50 text-red-800 p-3 text-sm">{error}</p>}
    {result&&<div className="rounded-2xl border bg-white p-4 space-y-4" aria-live="polite">
      <h3 className={'font-bold text-lg '+resultTone}>{resultHeading}</h3>
      {result.feasible&&!scheduledVisits&&excludedVisits>0&&<p className="text-sm text-gray-700">The requested visits cannot be scheduled with the supplied hours, journey times and return buffer. Review the reasons below and check again.</p>}
      {hasTimeline&&<><p className="text-sm text-gray-600">{trip&&<span className="block font-medium">{selected} · {day.timezone}</span>}Return to {day.hub}: <b>{clock(result.return_at)}</b> · Reserve {result.return_buffer} min</p><ol className="space-y-2">{result.timeline.map((s,i)=><li key={i} className="border-l-4 border-brand-400 pl-3 py-2"><p className="text-sm font-bold text-brand-700">{clock(s.start)}–{clock(s.end)}</p><p className="font-semibold">{s.name}</p><p className="text-xs text-gray-500">{s.travel_minutes} min travel beforehand{s.travel_source&&<> · {s.travel_source}</>}</p>{trip&&s.kind==='stop'&&<label className="flex items-center gap-2 mt-2 text-sm"><input type="checkbox" disabled={busy} checked={completed.includes(s.id)} onChange={e=>{setNotice('');setCompleted(c=>e.target.checked?[...c,s.id]:c.filter(id=>id!==s.id));}}/> Completed {s.name}</label>}</li>)}</ol><button onClick={copy} type="button" className="text-brand-700 underline text-sm font-semibold">Copy schedule</button></>}
      {result.excluded?.length>0&&<div><h4 className="font-bold">Not included</h4>{result.excluded.map(x=><div key={x.id} className="mt-2 text-sm"><b>{x.name}</b><p className="text-gray-600">{x.reason}</p></div>)}</div>}
      {result.warnings?.map(w=><p key={w} className="text-xs text-amber-800">{w}</p>)}
      {trip&&result.feasible&&scheduledVisits>0&&<button type="button" disabled={busy||!snapshot} onClick={save} className="w-full bg-brand-600 text-white rounded-xl p-3 font-bold">Save day &amp; progress</button>}
      <p className="text-xs text-gray-500">Verify dates and hours before travel. {trip?'Saved day plans are separate from the existing itinerary.':'Nothing has been saved to your itinerary.'}</p>
    </div>}
  </section>;
}
