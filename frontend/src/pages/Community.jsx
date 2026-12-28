import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, ArrowRight } from 'lucide-react';
import { INSPIRATIONS } from '../data/inspirations';

export default function Community() {
  const [query,setQuery]=useState('');
  const choices=INSPIRATIONS.filter(p=>p.name.toLowerCase().includes(query.trim().toLowerCase()));
  return <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
    <h1 className="text-3xl font-bold text-gray-900">Destination inspiration</h1>
    <p className="text-sm text-gray-600 mt-2">Explore ideas for your next trip. These are not published traveler itineraries.</p>
    <label className="block relative max-w-xl my-6">
      <span className="sr-only">Search destinations</span>
      <Search className="absolute left-3 top-3 w-5 h-5 text-gray-400"/>
      <input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search destinations" className="w-full pl-10 pr-4 py-3 rounded-xl border border-gray-200"/>
    </label>
    {choices.length===0&&<p className="text-gray-600">No matching destination ideas.</p>}
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
      {choices.map(p=><Link key={p.name} to={`/create-trip?prompt=${encodeURIComponent('Trip to '+p.name)}`} className="rounded-2xl overflow-hidden border bg-white hover:border-brand-400">
        <img src={p.img} alt="" loading="lazy" className="h-28 sm:h-36 w-full object-cover"/>
        <div className="p-3 flex items-center justify-between gap-2"><h2 className="text-sm sm:text-base font-semibold text-gray-800">{p.name}</h2><ArrowRight className="w-4 h-4 shrink-0 text-brand-600"/></div>
      </Link>)}
    </div>
  </main>;
}
