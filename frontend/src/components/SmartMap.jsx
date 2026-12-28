import {useEffect,useRef,useState} from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {apiCall} from '../services/api';

const categories=[['sights','Sights'],['food','Restaurants & cafés'],['hotel','Hotels'],['parks','Parks'],['museums','Museums']];
const attribution='Powered by <a href="https://www.geoapify.com/">Geoapify</a> | © <a href="https://openmaptiles.org/">OpenMapTiles</a> | © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
function validPoint(p){return p&&Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&Math.abs(p.lat)<=90&&Math.abs(p.lng)<=180;}
function describeError(e){return e.status===422?'City or route is uncertain. Refine the city, state and country.':e.status===404?'No matching city or route found. Try different inputs.':e.status===429?'Location service rate limit reached. Retry later.':'Location service unavailable. No invented map results will be shown.';}

export default function SmartMap({city,request=apiCall,onPlanPlaces}) {
  const [query,setQuery]=useState(city||''),[category,setCategory]=useState('sights');
  const [result,setResult]=useState(null),[selected,setSelected]=useState([]),[visited,setVisited]=useState([]);
  const [route,setRoute]=useState(null),[mode,setMode]=useState('drive'),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [gps,setGps]=useState(null),[tracking,setTracking]=useState(false),[startGps,setStartGps]=useState(false),[tileError,setTileError]=useState(false);
  const mapEl=useRef(null),mapRef=useRef(null),markerLayer=useRef(null),routeLayer=useRef(null),gpsLayer=useRef(null),watch=useRef(null),pending=useRef(null);
  const tileKey=import.meta.env.VITE_GEOAPIFY_PUBLIC_TILE_KEY;
  const stopGps=()=>{if(watch.current!==null)navigator.geolocation.clearWatch(watch.current);watch.current=null;setTracking(false);setGps(null);setStartGps(false);setRoute(null);};
  useEffect(()=>()=>{if(watch.current!==null)navigator.geolocation.clearWatch(watch.current);pending.current?.abort();},[]);
  useEffect(()=>{
    if(!result||!mapEl.current)return;
    // Leaflet's asynchronous zoom transition can outlive a removed map
    // during a fast re-search or navigation. Keep zooms synchronous.
    const map=L.map(mapEl.current,{scrollWheelZoom:false,zoomAnimation:false}).setView([result.location.lat,result.location.lng],12);
    const places=result.places.filter(validPoint);
    if(places.length)map.fitBounds(places.map(p=>[p.lat,p.lng]),{padding:[24,24],maxZoom:15,animate:false});
    mapRef.current=map;markerLayer.current=L.layerGroup().addTo(map);routeLayer.current=L.layerGroup().addTo(map);gpsLayer.current=L.layerGroup().addTo(map);
    if(tileKey){const tiles=L.tileLayer('https://maps.geoapify.com/v1/tile/osm-bright/{z}/{x}/{y}.png?apiKey='+encodeURIComponent(tileKey),{maxZoom:20,attribution});tiles.on('tileerror',()=>setTileError(true));tiles.addTo(map);}
    else map.attributionControl.addAttribution(attribution);
    return ()=>{map.remove();mapRef.current=null;markerLayer.current=null;routeLayer.current=null;gpsLayer.current=null;};
  },[result,tileKey]);
  useEffect(()=>{
    const map=mapRef.current,layer=markerLayer.current;if(!map||!layer||!result)return;
    layer.clearLayers();
    const places=result.places.filter(validPoint);
    places.forEach(p=>{
      const marker=L.circleMarker([p.lat,p.lng],{radius:8,color:selected.includes(p.id)?'#047857':'#2563eb',fillOpacity:.8}).addTo(layer);
      const popup=document.createElement('span');popup.textContent=p.name;marker.bindPopup(popup);
    });
  },[result,selected]);
  useEffect(()=>{
    const layer=routeLayer.current;if(!layer)return;layer.clearLayers();if(route?.geometry)L.geoJSON(route.geometry,{style:{color:'#0d9488',weight:5}}).addTo(layer);
  },[route,result]);
  useEffect(()=>{
    const layer=gpsLayer.current;if(!layer)return;layer.clearLayers();if(validPoint(gps)){L.circleMarker([gps.lat,gps.lng],{radius:8,color:'#dc2626',fillOpacity:1}).addTo(layer).bindTooltip('Your location');}
  },[gps,result]);
  const run=async(fn)=>{
    if(busy)return;const controller=new AbortController();pending.current?.abort();pending.current=controller;setBusy(true);setError('');
    try{await fn(controller.signal);}catch(e){if(e.name!=='AbortError')setError(describeError(e));}
    finally{if(pending.current===controller){pending.current=null;setBusy(false);}}
  };
  const search=e=>{e.preventDefault();setResult(null);setSelected([]);setVisited([]);setRoute(null);setTileError(false);run(async signal=>{
    const data=await request('/places?city='+encodeURIComponent(query.trim())+'&category='+category,{signal});
    if(!validPoint(data?.location)||typeof data.location.label!=='string'||!Array.isArray(data.places)||data.places.some(p=>!validPoint(p)||typeof p.name!=='string'||typeof p.id!=='string'))throw Error('Invalid response');
    setResult(data);
  });};
  const toggle=id=>{setRoute(null);setSelected(ids=>ids.includes(id)?ids.filter(x=>x!==id):ids.length<7?[...ids,id]:ids);};
  const calculate=()=>{setRoute(null);run(async signal=>{
    const points=selected.filter(id=>!visited.includes(id)).map(id=>result.places.find(p=>p.id===id)).filter(Boolean).map(p=>({lat:p.lat,lng:p.lng}));
    // GPS is only transmitted on this explicit route request.
    if(startGps&&validPoint(gps))points.unshift({lat:gps.lat,lng:gps.lng});
    const data=await request('/route',{method:'POST',signal,body:JSON.stringify({points,mode})});
    if(!Number.isFinite(data?.distance_m)||!Number.isFinite(data?.duration_seconds)||!data.geometry)throw Error('Invalid route response');setRoute(data);
  });};
  const startTracking=()=>{
    if(!navigator.geolocation){setError('Location unavailable in this browser.');return;}
    if(watch.current!==null)return;
    setError('');setTracking(true);
    watch.current=navigator.geolocation.watchPosition(pos=>setGps({lat:pos.coords.latitude,lng:pos.coords.longitude}),
      ()=>{setError('Location permission or GPS unavailable.');stopGps();},{enableHighAccuracy:false,maximumAge:10000,timeout:10000});
  };
  const maxStops=startGps?6:7;
  const remaining=selected.filter(id=>!visited.includes(id));
  return <section className="space-y-4">
    <div className="glass rounded-2xl p-4 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold text-2xl text-gray-900">Explore places</h2><details className="text-sm text-gray-600"><summary className="cursor-pointer font-medium text-brand-700">About results</summary><p className="mt-2 max-w-md">Search provider-listed locations. Confirm addresses, hours and prices before travelling.</p></details></div>
      <form onSubmit={search} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="text-sm font-semibold">City, state, country<input required minLength={2} maxLength={200} value={query} onChange={e=>setQuery(e.target.value)} disabled={busy} className="w-full p-3 rounded-lg border mt-1" placeholder="Ooty, Tamil Nadu, India"/></label>
        <label className="text-sm font-semibold">Category<select aria-label="Category" value={category} disabled={busy} onChange={e=>setCategory(e.target.value)} className="w-full p-3 rounded-lg border mt-1">{categories.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
        <button disabled={busy} className="sm:col-span-2 bg-brand-600 rounded-xl p-3 font-bold text-white disabled:opacity-50">{busy?'Loading…':'Find places'}</button>
      </form>
      {error&&<p role="alert" className="p-3 rounded-xl bg-red-50 text-red-800 text-sm">{error}</p>}
      {result&&<><p className="rounded-xl bg-brand-50 p-3 text-sm">Location: <b>{result.location.label}</b></p>
        <div ref={mapEl} aria-label="Provider map and route" className="h-72 sm:h-96 rounded-xl border bg-gray-100 relative z-0"/><div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600" aria-label="Map legend"><span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-blue-600"/>Places</span><span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-emerald-700"/>Selected</span>{route&&<span className="flex items-center gap-1.5"><span className="w-5 h-1 rounded-full bg-teal-600"/>Route</span>}{gps&&<span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-red-600"/>You</span>}</div>
        {(!tileKey||tileError)&&<p className="text-xs text-gray-500">Street basemap unavailable; only provider-listed markers and calculated route geometry are displayed.</p>}
        {result.places.length===0&&<p className="text-sm text-gray-500">No named places found in this category.</p>}
        <div className="flex items-center justify-between"><h3 className="font-semibold">Places</h3><span className="bg-brand-50 text-brand-700 rounded-full px-3 py-1 text-xs font-semibold">{selected.length} selected</span></div><div className="space-y-2 max-h-80 overflow-y-auto pr-1">{result.places.map(p=><div key={p.id} className="border rounded-xl p-3 flex justify-between gap-3 items-center"><div className="min-w-0"><p className="font-semibold break-words">{p.name}</p><p className="text-xs text-gray-500 break-words">{p.address}</p><p className="text-[11px] text-amber-800 mt-1">Hours and price: unconfirmed</p></div><button type="button" disabled={busy||(!selected.includes(p.id)&&selected.length>=maxStops)} onClick={()=>toggle(p.id)} className="shrink-0 border rounded-lg px-2 py-2 text-sm font-bold text-brand-700 disabled:opacity-50">{selected.includes(p.id)?'Remove':'Select'}</button></div>)}</div>
      </>}
      <p className="text-xs text-gray-500">Places and routes: <a href="https://www.geoapify.com/" className="underline">Geoapify</a> · © <a href="https://www.openstreetmap.org/copyright" className="underline">OpenStreetMap contributors</a>.</p>
    </div>
    {result&&<div className="glass rounded-2xl p-4 space-y-4"><div className="flex items-center justify-between gap-2"><h3 className="font-bold text-lg">Route plan</h3><span className="text-sm text-gray-500">{remaining.length} stops</span></div><details className="text-sm text-gray-600"><summary className="cursor-pointer text-brand-700">How routes work</summary><p className="mt-2">Stops follow your selection order. Mark a stop visited to skip it next time. Map selections are not saved to your itinerary.</p></details>
      {selected.length>0&&<ol className="list-decimal pl-5 space-y-2">{selected.map(id=>{const p=result.places.find(x=>x.id===id);return <li key={id} className="flex justify-between gap-2"><span>{p?.name}{visited.includes(id)?' · visited':''}</span><button disabled={busy} onClick={()=>{setVisited(v=>v.includes(id)?v.filter(x=>x!==id):[...v,id]);setRoute(null);}} className="text-brand-600 underline text-xs">{visited.includes(id)?'Undo':'Mark visited'}</button></li>;})}</ol>}
      <label className="text-sm font-semibold">Travel mode<select aria-label="Travel mode" value={mode} disabled={busy} onChange={e=>{setMode(e.target.value);setRoute(null);}} className="block w-full border rounded-lg p-2"><option value="drive">Car</option><option value="walk">Walk</option><option value="bicycle">Bicycle</option></select></label>
      <div className="border rounded-xl p-3"><p className="font-semibold text-sm">Live location (optional)</p><details className="text-xs text-gray-600"><summary className="cursor-pointer">Location privacy</summary><p className="mt-2">GPS stays local until you calculate a route from it. Map tiles may reveal the displayed area.</p></details>
        <button disabled={busy} type="button" onClick={tracking?stopGps:startTracking} className="text-brand-700 underline mt-2">{tracking?'Stop GPS':'Start GPS'}</button>
        {tracking&&<p className="text-sm text-gray-600">{gps?'Location available':'Waiting for GPS…'}</p>}
        {gps&&<label className="flex gap-2 text-sm items-center mt-2"><input type="checkbox" disabled={busy||selected.length>6} checked={startGps} onChange={e=>{setStartGps(e.target.checked);setRoute(null);}}/> Start route from my location</label>}
      </div>
      <button disabled={busy||remaining.length+(startGps&&gps?1:0)<2||remaining.length+(startGps&&gps?1:0)>7} onClick={calculate} className="w-full bg-brand-600 text-white rounded-xl p-3 font-bold disabled:opacity-50">Calculate route</button>
      {route&&<div className="border border-brand-200 rounded-xl p-4" aria-live="polite"><b>{(route.distance_m/1000).toFixed(1)} km · {Math.ceil(route.duration_seconds/60)} min estimated</b><p className="text-xs text-gray-600 mt-1">Estimate only · Add a travel buffer.</p></div>}
      {onPlanPlaces&&remaining.length>0?<button type="button" disabled={busy} onClick={()=>onPlanPlaces(remaining.map(id=>result.places.find(p=>p.id===id)).filter(Boolean).map(p=>({name:p.name,lat:p.lat,lng:p.lng})))} className="w-full border border-brand-300 rounded-xl p-3 font-semibold text-brand-700">Plan selected places ({remaining.length})</button>:<p className="text-xs text-gray-500">Add stops to Day Planner to save your itinerary.</p>}
    </div>}
  </section>;
}
