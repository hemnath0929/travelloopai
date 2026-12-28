import {useEffect,useRef,useState} from 'react';
import {CloudSun} from 'lucide-react';

function weatherCondition(code){
  if(!Number.isInteger(code))return 'Conditions unavailable';
  if(code===0)return 'Clear';
  if([1,2,3].includes(code))return 'Cloud cover';
  if([45,48].includes(code))return 'Fog';
  if([51,53,55,56,57,61,63,65,66,67,80,81,82].includes(code))return 'Rain or showers';
  if([71,73,75,77,85,86].includes(code))return 'Snow or snow showers';
  if([95,96,99].includes(code))return 'Thunderstorm';
  return 'Conditions unavailable';
}

// Weather is optional and must be enabled only after provider-use terms have
// been reviewed for the deployment. Requests require a deliberate click.
// Never infer travel-date conditions from a current-conditions response.
export default function CurrentWeather({cities,enabled=import.meta.env.VITE_WEATHER_ENABLED==='true',request=fetch}){
  const city=String(cities||'').split(',')[0].trim();
  const [result,setResult]=useState(null),[status,setStatus]=useState('idle');
  const pending=useRef(null);
  useEffect(()=>{
    setResult(null);setStatus('idle');
    return ()=>{pending.current?.abort();pending.current=null;};
  },[city,enabled]);
  const load=async()=>{
    if(!enabled||!city)return;
    pending.current?.abort();
    const controller=new AbortController();
    pending.current=controller;setStatus('loading');setResult(null);
    try{
      const geocode=await request('https://geocoding-api.open-meteo.com/v1/search?name='+encodeURIComponent(city)+'&count=1&format=json',{signal:controller.signal});
      if(!geocode.ok)throw Error('Geocoding unavailable');
      const evidence=(await geocode.json()).results?.[0];
      if(typeof evidence?.name!=='string'||!evidence.name.trim()||!Number.isFinite(evidence.latitude)||Math.abs(evidence.latitude)>90||!Number.isFinite(evidence.longitude)||Math.abs(evidence.longitude)>180)throw Error('Location unavailable');
      if(pending.current!==controller||controller.signal.aborted)return;
      const response=await request('https://api.open-meteo.com/v1/forecast?latitude='+evidence.latitude+'&longitude='+evidence.longitude+'&current_weather=true&timezone=auto',{signal:controller.signal});
      if(!response.ok)throw Error('Weather unavailable');
      const data=await response.json(),w=data.current_weather;
      if(!w||!Number.isFinite(w.temperature)||!Number.isFinite(w.windspeed)||typeof w.time!=='string'||typeof data.timezone!=='string'||!data.timezone)throw Error('Incomplete weather response');
      if(pending.current!==controller||controller.signal.aborted)return;
      setResult({city,label:[evidence.name,evidence.admin1,evidence.country].filter(Boolean).join(', '),time:w.time,timezone:data.timezone,temp:Math.round(w.temperature),wind:Math.round(w.windspeed),condition:weatherCondition(w.weathercode)});
      setStatus('ready');
    }catch{
      if(pending.current===controller&&!controller.signal.aborted)setStatus('unavailable');
    }finally{if(pending.current===controller)pending.current=null;}
  };
  const current=result?.city===city?result:null;
  return <section className="glass p-4 sm:p-6 rounded-2xl border border-brand-200 space-y-3" aria-live="polite">
    <h3 className="text-xl font-bold flex items-center gap-2"><CloudSun className="w-6 h-6 text-brand-500 shrink-0"/>Current weather</h3>
    <p className="text-sm text-gray-600">Current conditions only, not a forecast for your travel dates. Verify the matched location and check the forecast closer to departure.</p>
    {!enabled?<p className="text-sm text-gray-600">Weather unavailable: service not configured.</p>:<>
      <button type="button" disabled={!city||status==='loading'} onClick={load} className="border border-brand-200 text-brand-700 font-bold rounded-lg p-2 disabled:opacity-50">{status==='loading'?'Checking weather…':'Check current weather'}</button>
      <p className="text-xs text-gray-500">An explicit check sends the first destination name to Open-Meteo.</p>
      {status==='unavailable'&&<p className="text-sm text-amber-800">Weather unavailable. No weather estimates or packing advice are shown.</p>}
      {current&&<div className="bg-white rounded-xl border border-gray-200 p-3 space-y-1 text-sm">
        <p className="font-bold">{current.label}</p>
        <p className="text-xs text-gray-600">Observation: {current.time} · {current.timezone}</p>
        <p className="font-bold">{current.temp}°C · {current.condition}</p>
        <p>Wind: {current.wind} km/h</p>
        <p className="text-xs text-gray-500">Source: <a className="underline" href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a></p>
      </div>}
    </>}
  </section>;
}
