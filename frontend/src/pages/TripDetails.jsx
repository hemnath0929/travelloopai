import { useState, useEffect, lazy, Suspense } from 'react';
import { useParams } from 'react-router-dom';
import { apiCall } from '../services/api';
import { MapPin, Calendar, DollarSign, List, Sparkles, Download, Train, Plane, Car, Bus, Bike, Info, CheckSquare, Plus, Navigation } from 'lucide-react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, LineChart, Line, XAxis, YAxis, CartesianGrid } from 'recharts';
const SmartMap = lazy(() => import('../components/SmartMap'));
import ActualExpenses from '../components/ActualExpenses';
import DayPlanner from '../components/DayPlanner';
import CurrentWeather from '../components/CurrentWeather';

export default function TripDetails({ session, request = apiCall }) {
  const { id } = useParams();
  const [activeTab, setActiveTab] = useState('itinerary');
  const [mapDraftStops,setMapDraftStops]=useState([]);
  const [loading, setLoading] = useState(true);
  const [trip, setTrip] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [planningError, setPlanningError] = useState('');
  const [editingDayIndex, setEditingDayIndex] = useState(null);
  const [newActivity, setNewActivity] = useState({ time: '', name: '', cost: '' });

  const saveTripState = async (updatedTrip) => {
    try {
      await request(`/trips/${id}`, {
        method: 'PUT',
        body: JSON.stringify(updatedTrip)
      });
    } catch (e) { alert("Changes could not be saved. Please reload and retry."); }
  };

  const toggleChecklist = (idx) => {
    const updatedTrip = { ...trip };
    updatedTrip.checklist[idx].done = !updatedTrip.checklist[idx].done;
    setTrip(updatedTrip);
    saveTripState(updatedTrip);
  };

  const handleSaveActivity = (dayIndex) => {
    if (!newActivity.name) return;
    const updatedTrip = { ...trip };
    const costToAdd = parseInt(newActivity.cost) || 0;
    
    // Make a deep copy of the activities array to ensure React detects the change properly
    updatedTrip.itinerary[dayIndex].activities = [
      ...updatedTrip.itinerary[dayIndex].activities, 
      { 
        time: newActivity.time || '10:00 AM', 
        name: newActivity.name, 
        cost: costToAdd 
      }
    ];

    // LIVE GRAPH FIX: Update the budget array so the Pie Chart updates dynamically!
    if (costToAdd > 0) {
      const budgetCopy = [...(updatedTrip.budget || [])];
      const activitiesCatIndex = budgetCopy.findIndex(b => b.category.toLowerCase().includes('activit') || b.category.toLowerCase().includes('misc'));
      
      if (activitiesCatIndex >= 0) {
         budgetCopy[activitiesCatIndex].amount = Number(budgetCopy[activitiesCatIndex].amount) + costToAdd;
      } else {
         budgetCopy.push({ category: "Added Activities", amount: costToAdd });
      }
      updatedTrip.budget = budgetCopy;
    }

    setTrip(updatedTrip);
    saveTripState(updatedTrip);
    setEditingDayIndex(null);
    setNewActivity({ time: '', name: '', cost: '' });
  };

  const handleGenerateAI = async () => {
    if (!trip || !trip.cities) return;
    if ((trip.itinerary?.length||trip.budget?.length||trip.checklist?.length) && !window.confirm('Replace the saved itinerary, estimated budget and checklist with a new AI draft?')) return;
    setAiLoading(true);
    setPlanningError('');
    try {
      const data = await request('/generate-itinerary', {
        method: 'POST',
        body: JSON.stringify({ 
          prompt: `Generate a highly detailed trip plan for ${trip.cities} from ${trip.start_date} to ${trip.end_date}. 
                   Origin: ${trip.origin || 'Not provided'}.
                   Transport: ${trip.transport_mode || 'Not provided'}.
                   Travelers: ${trip.adults ?? 'Not provided'} Adults, ${trip.children ?? 'Not provided'} Children.
                   Total Budget: ${trip.total_budget ?? 'Not provided'} ${trip.currency_code ?? 'currency not provided'}.
                   User Preferences: ${trip.ai_prompt || 'None'}. 
                   Use the specified dates only. Return suggestions and estimates, not confirmed bookings or prices.`
        })
      });
      if (data.status === 'success' && data.data) {
        const updatedTrip = { 
          ...trip, 
          itinerary: data.data.itinerary,
          budget: data.data.budget,
          checklist: data.data.checklist,
          eco_impact: data.data.eco_impact
        };
        // Do not display a replacement draft as saved until the atomic write succeeds.
        await request(`/trips/${id}`, {method:'PUT',body:JSON.stringify(updatedTrip)});
        setTrip(updatedTrip);
        setActiveTab('itinerary');
      } else {
        throw new Error(data.detail || "API returned invalid response");
      }
    } catch (error) {
      setPlanningError("AI draft unavailable. Your existing itinerary and budget have not been changed.");
    } finally {
      setAiLoading(false);
    }
  };

  const handleDownloadPDF = () => {
    window.print();
  };

  const handleShare = async () => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(window.location.href);
      } else {
        const textArea = document.createElement("textarea");
        textArea.value = window.location.href;
        textArea.style.position = "absolute";
        textArea.style.left = "-999999px";
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand('copy');
        textArea.remove();
      }
      alert("Private trip link copied. Only your account can open it; use the PDF to share a copy.");
    } catch (err) {
      console.error("Failed to copy: ", err);
      alert("Failed to copy link. Please manually copy the URL from the address bar.");
    }
  };

  // Mock data for MVP
  useEffect(() => {
    const fetchTrip = async () => {
      try {
        const data = await request(`/trips/${id}`);
        setTrip(data);
      } catch (error) {
        setTrip(null);
        console.error("Trip could not be loaded", error);
      } finally {
        setLoading(false);
      }
    };
    fetchTrip();
  }, [id]);

  if (loading) return <div className="p-10 text-center animate-pulse">Loading trip details...</div>;
  if (!trip) return <div className="p-10 text-center">Trip unavailable. It may not exist or you may not have access.</div>;

  const COLORS = ['#14b8a6', '#f59e0b', '#3b82f6', '#ef4444'];
  const currency = trip.currency_code ? trip.currency_code + ' ' : '(currency unconfirmed) ';

  const dailyExpensesData = (Array.isArray(trip?.itinerary) ? trip.itinerary : []).map(day => {
    const totalCost = (Array.isArray(day?.activities) ? day.activities : []).reduce((sum, act) => sum + (Number(act?.cost) || 0), 0);
    return {
      name: `Day ${day?.day}`,
      amount: totalCost
    };
  });

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 py-4 pb-20 animate-fade-in">
      {/* Header */}
      <div className="bg-white rounded-2xl p-4 sm:p-6 mb-4 flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border border-gray-200">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 mb-2">{trip.title}</h1>
          <div className="flex flex-wrap gap-4 text-gray-500">
            <span className="flex items-center gap-1"><MapPin className="w-4 h-4"/> {trip.cities}</span>
            <span className="flex items-center gap-1"><Calendar className="w-4 h-4"/> {trip.start_date} to {trip.end_date}</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-3 mt-4 md:mt-0 w-full md:w-auto">
          <button 
            onClick={handleDownloadPDF}
            className="p-3 bg-white text-gray-700 font-bold rounded-xl shadow-sm border border-gray-200 hover:bg-gray-50 transition-colors"
            title="Download PDF"
          >
            <Download className="w-5 h-5" />
          </button>
          <button 
            onClick={handleShare}
            className="px-6 py-3 bg-white text-brand-600 font-bold rounded-xl shadow-sm border border-brand-100 hover:bg-brand-50 transition-colors"
          >
            Copy private link
          </button>
          <button 
            onClick={handleGenerateAI}
            disabled={aiLoading}
            title="Sends trip details to the configured AI provider"
            className="bg-brand-50 text-brand-600 px-4 py-3 rounded-xl font-bold flex items-center gap-2 hover:bg-brand-100 transition disabled:opacity-50 shadow-sm border border-brand-100"
          >
            <Sparkles className="w-4 h-4"/> {aiLoading ? 'Generating…' : 'Generate AI draft'}
          </button>
        </div>
      </div>

      <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        <details><summary className="cursor-pointer font-semibold">Planning information is not verified</summary><p className="mt-2">Confirm hours, transport times, prices and bookings before travelling. Generate AI draft sends trip details to the configured AI provider and replaces the saved itinerary, estimated budget and checklist if successful.</p></details>
      </div>
      {planningError && <div role="alert" className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{planningError}</div>}
      {/* Core trip tools are always visible, additional tools are grouped. */}
      <nav aria-label="Trip tools" className="mb-5 space-y-2">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {['itinerary', 'map', 'day planner', 'actual expenses'].map(tab => (
            <button aria-pressed={activeTab === tab} key={tab} onClick={() => setActiveTab(tab)}
              className={`capitalize rounded-xl py-3 px-2 text-sm font-semibold border ${activeTab === tab ? 'bg-brand-700 border-brand-700 text-white' : 'bg-white border-gray-200 text-gray-700'}`}>{tab}</button>
          ))}
        </div>
        <details className="border border-gray-200 rounded-xl bg-white p-3" open={['budget','checklist','eco','notes','invoice'].includes(activeTab)||undefined}>
          <summary className="cursor-pointer text-sm font-semibold text-gray-700">More trip tools{['budget','checklist','eco','notes','invoice'].includes(activeTab)?` · ${activeTab}`:''}</summary>
          <div className="flex flex-wrap gap-2 mt-3">
            {['budget','checklist','eco','notes','invoice'].map(tab=><button key={tab} onClick={()=>setActiveTab(tab)} aria-pressed={activeTab===tab} className={`capitalize text-sm px-3 py-2 rounded-lg border ${activeTab===tab?'bg-brand-50 border-brand-400 text-brand-800':'text-gray-700 border-gray-200'}`}>{tab==='eco'?'Eco Impact':tab}</button>)}
          </div>
        </details>
      </nav>

      {/* Content */}
      <div className={`grid grid-cols-1 gap-5 ${activeTab==='budget'?'lg:grid-cols-3':''}`}>
        <div className={activeTab==='budget'?'lg:col-span-2':'min-w-0'}>
          {activeTab === 'day planner' && <DayPlanner key={trip.id} trip={trip} request={request} mapDraftStops={mapDraftStops} onMapDraftUsed={()=>setMapDraftStops([])} />}
          {activeTab === 'actual expenses' && <ActualExpenses key={trip.id} trip={trip} request={request} />}
          {activeTab === 'itinerary' && (
            <div className="space-y-6">
              {(!Array.isArray(trip.itinerary)||!trip.itinerary.length)&&<div className="bg-white border rounded-2xl p-6 sm:p-8 text-center">
                <h2 className="text-xl font-bold text-gray-900">No itinerary draft yet</h2>
                <p className="mt-2 text-gray-600 text-sm">Build your daily schedule or explore places first.</p>
                <div className="flex flex-wrap justify-center gap-2 mt-5">
                  <button onClick={()=>setActiveTab('day planner')} className="rounded-xl bg-brand-700 text-white px-4 py-3 font-semibold">Plan a day</button>
                  <button onClick={()=>setActiveTab('map')} className="rounded-xl border border-gray-200 text-gray-700 px-4 py-3 font-semibold">Explore places</button>
                </div>
              </div>}
              {(Array.isArray(trip?.itinerary) ? trip.itinerary : []).map((day, idx) => {
                return (
                  <div key={idx} className="glass p-6 rounded-2xl shadow-sm border border-gray-100">
                    <h3 className="text-xl font-bold text-gray-800 mb-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-0">
                      <span className="flex items-center gap-3 flex-wrap">
                        Day {day?.day}
                        <span className="text-sm text-brand-600 bg-brand-50 px-2 py-0.5 rounded-full font-bold">Total: {currency}{(Array.isArray(day?.activities) ? day.activities : []).reduce((s, a) => s + (Number(a?.cost) || 0), 0)}</span>
                      </span>
                      <button onClick={() => setEditingDayIndex(idx)} className="text-sm font-medium text-brand-600 hover:underline">+ Add Activity</button>
                    </h3>
                  <div className="space-y-3">
                    {(Array.isArray(day?.activities) ? day.activities : []).map((act, i) => (
                      <div key={i} className="mb-3">
                        <div className="flex flex-col sm:flex-row justify-between sm:items-center p-4 bg-white/60 rounded-xl hover:bg-white transition-colors border border-gray-50 shadow-sm gap-2 sm:gap-0">
                          <div className="flex items-center gap-3 sm:gap-4 flex-wrap">
                            <span className="text-sm font-semibold text-brand-500 bg-brand-50 px-2 py-1 rounded-md">{act.time}</span>
                            <span className="font-medium text-gray-800">{act.name}</span>
                          </div>
                          <span className="text-gray-500 font-bold">{currency}{act.cost}</span>
                        </div>
                        {/* Feature 6: Optimal Transport Compare */ }

                      </div>
                    ))}
                    
                    {editingDayIndex === idx && (
                      <div className="flex flex-col md:flex-row gap-3 p-4 bg-brand-50 rounded-xl border border-brand-200 mt-4 animate-fade-in shadow-inner">
                        <input 
                          type="text" 
                          placeholder="Time (e.g. 10:00 AM)" 
                          className="px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 flex-shrink-0"
                          value={newActivity.time}
                          onChange={(e) => setNewActivity({...newActivity, time: e.target.value})}
                        />
                        <input 
                          type="text" 
                          placeholder="Activity Name (e.g. Louvre Museum)" 
                          className="px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 flex-1"
                          value={newActivity.name}
                          onChange={(e) => setNewActivity({...newActivity, name: e.target.value})}
                          autoFocus
                        />
                        <input 
                          type="number" 
                          placeholder="Cost" 
                          className="px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 w-24"
                          value={newActivity.cost}
                          onChange={(e) => setNewActivity({...newActivity, cost: e.target.value})}
                        />
                        <div className="flex gap-2">
                           <button onClick={() => handleSaveActivity(idx)} className="bg-brand-600 text-white px-4 py-2 rounded-lg text-sm font-bold hover:bg-brand-700 transition shadow-sm">Save</button>
                           <button onClick={() => { setEditingDayIndex(null); setNewActivity({time:'', name:'', cost:''}) }} className="bg-white text-gray-700 border border-gray-200 px-4 py-2 rounded-lg text-sm font-bold hover:bg-gray-50 transition shadow-sm">Cancel</button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ); })}
            </div>
          )}

          {activeTab === 'budget' && (
            <div className="glass p-6 rounded-2xl shadow-sm border border-gray-100">
              <h3 className="text-xl font-bold text-gray-800 mb-6">Estimated budget</h3>
              <div className="space-y-4">
                {(Array.isArray(trip?.budget) ? trip.budget : []).map((item, idx) => (
                  <div key={idx} className="flex justify-between items-center p-4 bg-white/60 rounded-xl">
                    <span className="font-medium text-gray-800">{item.category}</span>
                    <span className="font-bold text-gray-900">{currency}{item.amount}</span>
                  </div>
                ))}
                <div className="pt-4 mt-4 border-t border-gray-200 flex justify-between items-center px-4">
                  <span className="font-bold text-xl text-gray-800">Total</span>
                  <span className="font-bold text-2xl text-brand-600">{currency}{(Array.isArray(trip?.budget) ? trip.budget : []).reduce((a,b)=>a+(Number(b?.amount)||0),0)}</span>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'checklist' && (
            <div className="space-y-6">
              <CurrentWeather cities={trip.cities} />

              <div className="glass p-6 rounded-2xl shadow-sm border border-gray-100">
                <h3 className="text-xl font-bold text-gray-800 mb-6 flex items-center gap-2">
                  <List className="w-5 h-5 text-brand-500"/> Your Packing Checklist
                </h3>
                <div className="space-y-2">
                  {(Array.isArray(trip?.checklist) ? trip.checklist : []).map((item, idx) => (
                    <label key={idx} className="flex items-center gap-3 p-3 hover:bg-white/60 rounded-xl cursor-pointer transition border border-transparent hover:border-gray-100">
                      <input 
                        type="checkbox" 
                        checked={item.done} 
                        onChange={() => toggleChecklist(idx)}
                        className="w-5 h-5 rounded text-brand-500 focus:ring-brand-500" 
                      />
                      <span className={`font-medium ${item.done ? 'line-through text-gray-400' : 'text-gray-800'}`}>{item.item}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'map' && (
             <Suspense fallback={<p>Loading map…</p>}><SmartMap city={trip.cities} request={request} onPlanPlaces={places=>{setMapDraftStops(places);setActiveTab('day planner');}} /></Suspense>
          )}

          {activeTab === 'eco' && (
             <div className="glass p-8 rounded-3xl shadow-sm border border-green-100 bg-green-50/30">
               <div className="flex items-center justify-between mb-8">
                 <div>
                   <h3 className="text-2xl font-bold text-green-800 flex items-center gap-2">
                     🌿 Travel Impact Model (TIM)
                   </h3>
                   <p className="text-green-600">Your trip's estimated environmental footprint.</p>
                 </div>
                 <div className="bg-white px-6 py-4 rounded-2xl shadow-sm border border-green-200 text-center">
                   <p className="text-sm font-bold text-gray-500 uppercase">Eco Score</p>
                   <p className="text-4xl font-black text-green-500">{trip.eco_impact?.eco_score || 'Not assessed'}</p>
                 </div>
               </div>

               <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 mb-8 flex items-center gap-6">
                 <div className="w-16 h-16 bg-red-50 rounded-full flex items-center justify-center text-red-500 font-bold text-xl shrink-0">
                    CO₂
                 </div>
                 <div className="flex-1">
                   <div className="flex justify-between mb-2">
                     <span className="font-bold text-gray-800">Estimated Carbon Footprint</span>
                     <span className="font-bold text-red-500">{trip.eco_impact?.co2_kg == null ? 'Not assessed' : `${trip.eco_impact.co2_kg} kg`}</span>
                   </div>
                   <div className="w-full bg-gray-100 rounded-full h-3">
                     <div className="bg-gradient-to-r from-green-400 via-yellow-400 to-red-500 h-3 rounded-full" style={{width: `${Math.min((trip.eco_impact?.co2_kg || 0)/10, 100)}%`}}></div>
                   </div>
                   <p className="text-xs text-gray-500 mt-2">Based on Google TIM average flight and hotel emission data for this route.</p>
                 </div>
               </div>

               <h4 className="font-bold text-gray-800 mb-4 text-lg">Ways to offset your impact:</h4>
               <div className="space-y-3">
                 {(Array.isArray(trip?.eco_impact?.tips) ? trip.eco_impact.tips : []).map((tip, idx) => (
                   <div key={idx} className="flex items-start gap-3 p-4 bg-white/60 rounded-xl border border-green-50">
                     <div className="w-6 h-6 rounded-full bg-green-100 text-green-600 flex items-center justify-center shrink-0 mt-0.5">✓</div>
                     <p className="font-medium text-gray-800">{tip}</p>
                   </div>
                 ))}
                 {(!trip.eco_impact || !trip.eco_impact.tips || trip.eco_impact.tips.length === 0) && (
                   <p className="text-gray-500 italic">Generate your trip with AI to see customized eco-tips.</p>
                 )}
               </div>
             </div>
          )}

          {activeTab === 'notes' && (
             <div className="glass p-6 rounded-2xl shadow-sm border border-gray-100 min-h-[400px]">
                <h3 className="text-xl font-bold text-gray-800 mb-6 flex justify-between items-center">
                  Trip Journal / Notes
                  <button className="text-sm font-medium text-brand-600 hover:underline">+ New Note</button>
                </h3>
                 <textarea 
                  className="w-full h-64 p-4 rounded-xl border border-gray-200 focus:ring-2 focus:ring-brand-500 bg-white/70 outline-none resize-none"
                  placeholder="Jot down memories, important addresses, or travel thoughts here..."
                  value={trip.notes || ''}
                  onChange={(e) => setTrip({...trip, notes: e.target.value})}
                  onBlur={() => saveTripState(trip)}
                ></textarea>
                <div className="mt-4 flex justify-between items-center text-sm">
                  <p className="text-gray-500">Notes save automatically when you type.</p>
                  <button onClick={() => saveTripState(trip)} className="bg-gray-900 text-white px-6 py-2 rounded-xl font-bold hover:bg-black transition-colors">Save Notes</button>
                </div>
             </div>
          )}

          {activeTab === 'invoice' && (
             <div className="glass p-8 rounded-2xl shadow-sm border border-gray-100">
                <div className="flex justify-between items-start mb-8 pb-6 border-b border-gray-200">
                  <div>
                    <h3 className="text-2xl font-bold text-gray-900">Expense Summary</h3>
                    <p className="text-gray-500">Invoice / Final Billing for {trip.title}</p>
                  </div>
                  <button onClick={handleDownloadPDF} className="border border-brand-200 text-brand-600 px-4 py-2 rounded-lg font-medium hover:bg-brand-50 transition-colors flex items-center gap-2">
                    <Download className="w-4 h-4" /> Download PDF
                  </button>
                </div>
                
                <table className="w-full text-left">
                  <thead>
                    <tr className="text-gray-500 border-b border-gray-200">
                      <th className="pb-3 font-semibold">Category</th>
                      <th className="pb-3 font-semibold text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(Array.isArray(trip?.budget) ? trip.budget : []).map((item, idx) => (
                      <tr key={idx} className="border-b border-gray-100">
                        <td className="py-4 font-medium text-gray-800">{item.category}</td>
                        <td className="py-4 font-medium text-gray-900 text-right">{currency}{item.amount}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td className="pt-6 font-bold text-xl text-gray-800">Grand Total</td>
                      <td className="pt-6 font-bold text-2xl text-brand-600 text-right">{currency}{(Array.isArray(trip?.budget) ? trip.budget : []).reduce((a,b)=>a+(Number(b?.amount)||0),0)}</td>
                    </tr>
                  </tfoot>
                </table>
             </div>
          )}
        </div>

        {/* Sidebar Analytics/Summary */}
        {activeTab==='budget'&&<div className="lg:col-span-1 space-y-6">
          <div className="glass p-6 rounded-2xl shadow-sm border border-gray-100 text-center">
            <h3 className="font-bold text-gray-800 mb-4 text-left">Expense Breakdown</h3>
            <div className="h-48 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={Array.isArray(trip?.budget) ? trip.budget : []} cx="50%" cy="50%" innerRadius={60} outerRadius={80} paddingAngle={5} dataKey="amount">
                    {(Array.isArray(trip?.budget) ? trip.budget : []).map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap justify-center gap-3 mt-4">
               {(Array.isArray(trip?.budget) ? trip.budget : []).map((item, idx) => (
                 <div key={idx} className="flex items-center gap-1 text-xs font-medium text-gray-600">
                   <div className="w-3 h-3 rounded-full" style={{backgroundColor: COLORS[idx % COLORS.length]}}></div>
                   {item.category}
                 </div>
               ))}
            </div>
          </div>
          
          <div className="glass p-6 rounded-2xl shadow-sm border border-gray-100 text-center">
            <h3 className="font-bold text-gray-800 mb-4 text-left">Daily Expenses</h3>
            <div className="h-48 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={dailyExpensesData} margin={{top: 10, right: 10, left: -20, bottom: 0}}>
                  <XAxis dataKey="name" tick={{fontSize: 10}} axisLine={false} tickLine={false} />
                  <YAxis tick={{fontSize: 10}} axisLine={false} tickLine={false} tickFormatter={(value) => `${currency}${value}`} />
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
                  <Tooltip formatter={(value) => [`${currency}${value}`, 'Cost']} cursor={{stroke: '#e5e7eb', strokeWidth: 2}} contentStyle={{borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} />
                  <Line type="monotone" dataKey="amount" stroke="#3b82f6" strokeWidth={3} dot={{r: 4, fill: '#3b82f6', strokeWidth: 2, stroke: '#fff'}} activeDot={{r: 6}} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

        </div>}
      </div>
    </div>
  );
}
