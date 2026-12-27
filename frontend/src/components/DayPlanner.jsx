import { useState } from 'react';
import { apiCall } from '../services/api';
const minutes = value => {const [h,m]=String(value).split(':').map(Number);return h*60+m;};
const clock = n => String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
const fieldClass='w-full block border border-gray-200 rounded-lg px-3 py-2 bg-white';
function Field({label,children}) {return <label className="text-sm text-gray-700 font-medium">{label}{children}</label>;}
export default function DayPlanner({ request = apiCall }) {
  const [day,setDay]=useState({start:'09:00',end:'18:00',hub:'',return_buffer:15});
  const [stops,setStops]=useState([]),[legs,setLegs]=useState([]);
  const [meal,setMeal]=useState({enabled:false,location:'hub',start:'12:00',end:'12:30'});
  const [result,setResult]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const invalidate=fn=>{setResult(null);setError('');fn();};
  const updateDay=e=>invalidate(()=>setDay({...day,[e.target.name]:e.target.value}));
  const addStop=()=>invalidate(()=>setStops(s=>[...s,{id:crypto.randomUUID(),name:'',duration:45,availability:'unknown',opens:'09:00',closes:'17:00',source:''}]));
  const changeStop=(id,key,value)=>invalidate(()=>setStops(s=>s.map(x=>x.id===id?{...x,[key]:value}:x)));
  const removeStop=(id)=>invalidate(()=>{setStops(s=>s.filter(x=>x.id!==id));setLegs(l=>l.filter(x=>x.start!==id&&x.end!==id));if(meal.location===id)setMeal({...meal,location:'hub'});});
  const locations=[{id:'hub',name:day.hub || 'Start / return hub'},...stops.map((x,i)=>({...x,name:x.name||'Stop '+(i+1)}))];
  const locationOptions=locations.map(x=><option key={x.id} value={x.id}>{x.name}</option>);
  const addLeg=()=>invalidate(()=>setLegs(l=>[...l,{id:crypto.randomUUID(),start:'hub',end:stops[0]?.id||'',minutes:15,source:''}]));
  const changeLeg=(id,key,value)=>invalidate(()=>setLegs(l=>l.map(x=>x.id===id?{...x,[key]:value}:x)));
  const submit=async e=>{
    e.preventDefault();setError('');setResult(null);setBusy(true);
    try {
      const {hub,...rest}=day;
      const data=await request('/planner/day',{method:'POST',body:JSON.stringify({
        hub:'hub',start:minutes(rest.start),end:minutes(rest.end),return_buffer:Number(rest.return_buffer),
        stops:stops.map(({id,name,duration,availability,opens,closes,source})=>({id,name,duration:Number(duration),availability,...(availability==='confirmed'?{opens:minutes(opens),closes:minutes(closes),source}:{})})),
        legs:legs.map(({start,end,minutes,source})=>({start,end,minutes:Number(minutes),source})),
        meal:meal.enabled?{location:meal.location,start:minutes(meal.start),end:minutes(meal.end)}:null
      })});
      if(typeof data.feasible!=='boolean'||!Array.isArray(data.timeline))throw Error('Invalid result');
      setResult(data);
    } catch (e) { setError(e.status===422?'Review hours, duplicate route legs, meal time and return buffer.':'Schedule check failed. No changes were saved.');}
    finally {setBusy(false);}
  };
  const copy=async()=>{
    if(!result?.feasible)return;
    const lines=result.timeline.map(s=>clock(s.start)+'–'+clock(s.end)+' · '+s.name);
    lines.push('Return to '+day.hub+' at '+clock(result.return_at),'Return buffer: '+result.return_buffer+' min','Based on manually supplied data; verify sources before travel.');
    try {await navigator.clipboard.writeText(lines.join('\n'));}catch{setError('Copy unavailable in this browser.');}
  };
  return <section className="glass p-4 sm:p-6 rounded-2xl space-y-6">
    <div><p className="text-xs uppercase tracking-widest text-brand-600 font-bold">Schedule feasibility</p><h2 className="text-2xl font-bold text-gray-900">Plan a realistic day</h2><p className="text-sm text-gray-600 mt-1">Enter opening hours and journey times you have checked. TravelLoop checks which stops fit, including a return buffer. It does not verify the sources itself or invent missing routes.</p></div>
    <form onSubmit={submit} className="space-y-5">
      <fieldset disabled={busy} className="space-y-3">
        <legend className="font-bold text-gray-900">1. Day and return time</legend>
        <Field label="Start and return location"><input required name="hub" value={day.hub} onChange={updateDay} maxLength={80} placeholder="Hotel, station or home" className={fieldClass}/></Field>
        <div className="grid grid-cols-2 gap-3"><Field label="Start"><input type="time" required name="start" value={day.start} onChange={updateDay} className={fieldClass}/></Field><Field label="Return by"><input type="time" required name="end" value={day.end} onChange={updateDay} className={fieldClass}/></Field></div>
        <Field label="Return buffer (minutes)"><input type="number" required min="0" max="240" name="return_buffer" value={day.return_buffer} onChange={updateDay} className={fieldClass}/></Field>
      </fieldset>
      <fieldset disabled={busy} className="space-y-3 border-t pt-4">
        <legend className="font-bold text-gray-900">2. Candidate stops</legend>
        {stops.map((s,i)=><div key={s.id} className="rounded-xl border p-3 space-y-3">
          <div className="flex justify-between"><b>Stop {i+1}</b><button type="button" onClick={()=>removeStop(s.id)} className="text-red-600 text-sm">Remove</button></div>
          <Field label="Place name"><input required value={s.name} onChange={e=>changeStop(s.id,'name',e.target.value)} maxLength={160} className={fieldClass}/></Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3"><Field label="Visit duration (minutes)"><input required min="1" max="1440" type="number" value={s.duration} onChange={e=>changeStop(s.id,'duration',e.target.value)} className={fieldClass}/></Field>
          <Field label="Opening status"><select value={s.availability} onChange={e=>changeStop(s.id,'availability',e.target.value)} className={fieldClass}><option value="unknown">Unverified</option><option value="confirmed">Checked opening hours</option><option value="closed">Closed</option></select></Field></div>
          {s.availability==='confirmed'&&<><div className="grid grid-cols-2 gap-3"><Field label="Opens"><input required type="time" value={s.opens} onChange={e=>changeStop(s.id,'opens',e.target.value)} className={fieldClass}/></Field><Field label="Closes"><input required type="time" value={s.closes} onChange={e=>changeStop(s.id,'closes',e.target.value)} className={fieldClass}/></Field></div><Field label="Hours source"><input required maxLength={300} placeholder="Official site / checked date" value={s.source} onChange={e=>changeStop(s.id,'source',e.target.value)} className={fieldClass}/></Field></>}
        </div>)}
        <button type="button" disabled={stops.length>=7} onClick={addStop} className="border border-brand-200 text-brand-700 rounded-lg p-2 font-bold disabled:opacity-50">+ Add stop ({stops.length}/7)</button>
      </fieldset>
      <fieldset disabled={busy} className="space-y-3 border-t pt-4">
        <legend className="font-bold">3. Confirmed travel legs</legend><p className="text-xs text-gray-500">Enter directional journey times, including start and return legs. Reverse journeys are separate; missing legs stay unknown.</p>
        {legs.map((l,i)=><div key={l.id} className="border rounded-xl p-3 space-y-3">
          <div className="flex justify-between"><b>Leg {i+1}</b><button type="button" onClick={()=>invalidate(()=>setLegs(v=>v.filter(x=>x.id!==l.id)))} className="text-red-600 text-sm">Remove</button></div>
          <div className="grid grid-cols-2 gap-3"><Field label="From"><select aria-label="From" required value={l.start} onChange={e=>changeLeg(l.id,'start',e.target.value)} className={fieldClass}>{locationOptions}</select></Field><Field label="To"><select aria-label="To" required value={l.end} onChange={e=>changeLeg(l.id,'end',e.target.value)} className={fieldClass}>{locationOptions}</select></Field></div>
          <Field label="Travel minutes including buffer"><input required type="number" min="1" max="1440" value={l.minutes} onChange={e=>changeLeg(l.id,'minutes',e.target.value)} className={fieldClass}/></Field><Field label="Route source"><input required maxLength={300} placeholder="Route estimate source and date" value={l.source} onChange={e=>changeLeg(l.id,'source',e.target.value)} className={fieldClass}/></Field>
        </div>)}
        <button type="button" disabled={!stops.length||legs.length>=56} onClick={addLeg} className="border border-brand-200 text-brand-700 rounded-lg p-2 font-bold disabled:opacity-50">+ Add journey</button>
      </fieldset>
      <fieldset disabled={busy} className="border-t pt-4 space-y-3"><legend className="font-bold">4. Meal break</legend>
        <label className="flex items-center gap-2"><input type="checkbox" checked={meal.enabled} onChange={e=>invalidate(()=>setMeal({...meal,enabled:e.target.checked}))}/> Reserve a fixed meal break</label>
        {meal.enabled&&<><Field label="Meal location"><select aria-label="Meal location" value={meal.location} onChange={e=>invalidate(()=>setMeal({...meal,location:e.target.value}))} className={fieldClass}>{locationOptions}</select></Field><div className="grid grid-cols-2 gap-3"><Field label="Start"><input type="time" required value={meal.start} onChange={e=>invalidate(()=>setMeal({...meal,start:e.target.value}))} className={fieldClass}/></Field><Field label="End"><input type="time" required value={meal.end} onChange={e=>invalidate(()=>setMeal({...meal,end:e.target.value}))} className={fieldClass}/></Field></div></>}
      </fieldset>
      <button disabled={busy||!stops.length} className="w-full bg-brand-600 text-white rounded-xl p-3 font-bold disabled:opacity-50">{busy?'Checking…':'Check day schedule'}</button>
    </form>
    {error&&<p role="alert" className="rounded-xl bg-red-50 text-red-800 p-3 text-sm">{error}</p>}
    {result&&<div className="rounded-2xl border bg-white p-4 space-y-4" aria-live="polite">
      <h3 className={'font-bold text-lg '+(result.feasible?'text-green-700':'text-red-700')}>{result.feasible?'Feasible with supplied data':'No feasible schedule'}</h3>
      {result.feasible&&<><p className="text-sm text-gray-600">Return to {day.hub}: <b>{clock(result.return_at)}</b> · Reserve {result.return_buffer} min</p><ol className="space-y-2">{result.timeline.map((s,i)=><li key={i} className="border-l-4 border-brand-400 pl-3 py-2"><p className="text-sm font-bold text-brand-700">{clock(s.start)}–{clock(s.end)}</p><p className="font-semibold">{s.name}</p><p className="text-xs text-gray-500">{s.travel_minutes} min travel beforehand</p></li>)}</ol><button onClick={copy} type="button" className="text-brand-700 underline text-sm font-semibold">Copy schedule</button></>}
      {result.excluded?.length>0&&<div><h4 className="font-bold">Not included</h4>{result.excluded.map(x=><div key={x.id} className="mt-2 text-sm"><b>{x.name}</b><p className="text-gray-600">{x.reason}</p></div>)}</div>}
      <p className="text-xs text-gray-500">This is a constraint check only. Nothing has been saved to your itinerary.</p>
    </div>}
  </section>;
}
