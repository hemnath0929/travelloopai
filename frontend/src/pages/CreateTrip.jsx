import { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { apiCall } from '../services/api';
import { MapPin, Calendar, Type, Sparkles, Wand2, Users, Navigation, Train, Plane, Car, Bus, Bike } from 'lucide-react';
import { CURRENCIES } from '../utils/money';

export default function CreateTrip({ session }) {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const initialPrompt = searchParams.get('prompt') || '';

  const [formData, setFormData] = useState({
    title: '',
    origin: '',
    cities: '',
    transport_mode: 'Train',
    start_date: '',
    end_date: '',
    budget: 5000,
    currency_code: 'INR',
    adults: 1,
    children: 0,
    ai_prompt: initialPrompt
  });

  const [styles, setStyles] = useState([]);
  const availableStyles = ['Adventure', 'Luxury', 'Backpacking', 'Family', 'Culture', 'Romantic'];

  const toggleStyle = (style) => {
    setStyles(prev => prev.includes(style) ? prev.filter(s => s !== style) : [...prev, style]);
  };

  // Preferences remain local until the traveler explicitly creates the trip.
  // Place verification and optional provider lookups happen on the saved trip.
  const handleMagicFill = () => {
    const prompt = formData.ai_prompt.trim();
    const match = prompt.match(/\b(?:trip to|days? in|nights? in|days? to)\s+([\p{L}][\p{L} .'-]*?)(?=[,;.]|\s+(?:with|for|under|mostly|and)\b|$)/iu);
    if (!match) {
      alert('Please enter a destination explicitly, or complete the fields below.');
      return;
    }
    const city = match[1].trim();
    setFormData(prev => ({
      ...prev,
      cities: prev.cities || city,
      title: prev.title || `${city} Trip`,
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      let finalPrompt = formData.ai_prompt;
      if (styles.length > 0) {
        finalPrompt += ` [Preferences: ${styles.join(', ')}]`;
      }
      if (formData.adults > 1 || formData.children > 0) {
        finalPrompt += ` [Travelers: ${formData.adults} Adults, ${formData.children} Children]`;
      }

      // Send to backend
      const res = await apiCall('/create-trip', {
        method: 'POST',
        body: JSON.stringify({ ...formData, ai_prompt: finalPrompt, user_id: session.user.id })
      });
      // Redirect to trip details
      if (!res.id) throw new Error('Trip ID missing');
      navigate(`/trip/${res.id}`);
    } catch (error) {
      alert('Trip could not be saved. Please sign in and try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleChange = (e) => setFormData({ ...formData, [e.target.name]: e.target.value });

  return (
    <div className="flex min-h-[calc(100vh-4rem)] animate-fade-in">
      {/* Left Form Side */}
      <div className="w-full lg:w-[55%] p-8 lg:p-12 overflow-y-auto">
        <div className="max-w-xl mx-auto">
          <div className="text-center md:text-left mb-10">
            <h1 className="text-4xl font-bold text-gray-900 mb-2">Where to next?</h1>
            <p className="text-gray-500 text-lg">Enter your trip details, then review places and build a day-by-day plan.</p>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-6">
            
            {/* Optional preferences and local destination extraction */}
            <div className="p-6 rounded-2xl bg-gradient-to-br from-indigo-50 via-purple-50 to-brand-50 border border-brand-200 shadow-sm relative overflow-hidden group">
              <div className="absolute -right-6 -top-6 opacity-10 group-hover:scale-110 transition-transform duration-700"><Sparkles className="w-32 h-32 text-brand-600"/></div>
              <div className="relative z-10 space-y-4">
                <div className="flex justify-between items-center">
                  <label className="text-xs font-extrabold text-brand-800 flex items-center gap-2 uppercase tracking-wide"><Sparkles className="w-4 h-4"/> Trip preferences</label>
                  <button type="button" onClick={handleMagicFill} className="text-xs bg-brand-600 text-white px-4 py-2 rounded-full font-bold hover:bg-brand-700 hover:shadow-md hover:-translate-y-0.5 transition-all flex items-center gap-2 shadow-sm">
                    <Wand2 className="w-3.5 h-3.5" /> Suggest destination
                  </button>
                </div>
                <textarea name="ai_prompt" value={formData.ai_prompt} onChange={handleChange} placeholder="e.g. 5 days in Bali, mostly beaches and food" rows="2" aria-label="Trip preferences" className="w-full px-5 py-4 rounded-xl border-2 border-transparent focus:border-brand-300 focus:ring-4 focus:ring-brand-100 bg-white/90 backdrop-blur-sm transition-all text-gray-800 text-lg shadow-inner placeholder:text-gray-400"></textarea>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
              <div className="space-y-2 md:col-span-2">
                <label className="text-sm font-semibold text-gray-700 flex items-center gap-2"><Type className="w-4 h-4 text-brand-500"/> Trip Name</label>
                <input name="title" value={formData.title} onChange={handleChange} required placeholder="e.g. Summer Eurotrip" className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-brand-400 focus:ring-4 focus:ring-brand-100 bg-white shadow-sm transition-all text-gray-900 font-medium" />
              </div>
              <div className="space-y-2 md:col-span-1">
                <label className="text-sm font-semibold text-gray-700 flex items-center gap-2"><Users className="w-4 h-4 text-brand-500"/> Adults</label>
                <input type="number" name="adults" min="1" max="20" value={formData.adults} onChange={handleChange} required className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-brand-400 focus:ring-4 focus:ring-brand-100 bg-white shadow-sm transition-all text-gray-900 font-bold" />
              </div>
              <div className="space-y-2 md:col-span-1">
                <label className="text-sm font-semibold text-gray-700 flex items-center gap-2 opacity-80"><Users className="w-4 h-4"/> Kids (&lt;18)</label>
                <input type="number" name="children" min="0" max="20" value={formData.children} onChange={handleChange} required className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-brand-400 focus:ring-4 focus:ring-brand-100 bg-white shadow-sm transition-all text-gray-900 font-bold" />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-2">
                <label className="text-sm font-semibold text-gray-700 flex items-center gap-2"><Navigation className="w-4 h-4 text-brand-500"/> Starting Location (Origin)</label>
                <input 
                  name="origin" 
                  value={formData.origin} 
                  onChange={handleChange} 
                  required 
                  placeholder="Enter your starting city"
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-brand-400 focus:ring-4 focus:ring-brand-100 bg-white shadow-sm transition-all text-gray-900 font-medium" 
                />
              </div>

              <div className="space-y-2">
                <div className="flex justify-between items-center">
                  <label className="text-sm font-semibold text-gray-700 flex items-center gap-2"><Train className="w-4 h-4 text-brand-500"/> Mode of Transport</label>

                </div>
                <div className="grid grid-cols-5 gap-1.5 bg-gray-100 p-1.5 rounded-xl border border-gray-200">
                  {[
                    { mode: 'Train', icon: Train },
                    { mode: 'Flight', icon: Plane },
                    { mode: 'Car', icon: Car },
                    { mode: 'Bus', icon: Bus },
                    { mode: 'Bike', icon: Bike }
                  ].map(({ mode, icon: Icon }) => {
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setFormData(prev => ({ ...prev, transport_mode: mode }))}
                        title={mode}
                        className={`flex flex-col items-center justify-center py-2 rounded-lg text-xs font-bold transition-all relative ${
                          formData.transport_mode === mode
                            ? 'bg-brand-600 text-white shadow-md scale-105'
                            : 'text-gray-600 hover:bg-white/60'
                        }`}
                      >
                        <Icon className="w-4 h-4 mb-0.5" />
                        {mode}
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs text-gray-500">Transport preference only; availability and feasibility are not yet verified.</p>
              </div>
            </div>

            <div className="space-y-2 relative">
              <label className="text-sm font-semibold text-gray-700 flex items-center gap-2"><MapPin className="w-4 h-4 text-brand-500"/> Destination City / Country</label>
              <input 
                name="cities" 
                value={formData.cities} 
                onChange={handleChange}
                required 
                placeholder="e.g. Chennai, Tokyo, Paris" 
                className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-brand-400 focus:ring-4 focus:ring-brand-100 bg-white shadow-sm transition-all text-gray-900 font-medium" 
              />
              <p className="text-xs text-gray-500">Include the state or country if needed. Verify places in the trip planner.</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-2">
                <label className="text-sm font-semibold text-gray-700 flex items-center gap-2"><Calendar className="w-4 h-4 text-brand-500"/> Start Date</label>
                <input type="date" name="start_date" value={formData.start_date} onChange={handleChange} required className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-brand-400 focus:ring-4 focus:ring-brand-100 bg-white shadow-sm transition-all text-gray-900 font-medium" />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-semibold text-gray-700 flex items-center gap-2"><Calendar className="w-4 h-4 text-brand-500"/> End Date</label>
                <input type="date" name="end_date" value={formData.end_date} onChange={handleChange} required className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:border-brand-400 focus:ring-4 focus:ring-brand-100 bg-white shadow-sm transition-all text-gray-900 font-medium" />
              </div>
            </div>

            {/* Travel Style Chips */}
            <div className="space-y-2 mt-2">
              <label className="text-sm font-semibold text-gray-700">Travel Vibe (Optional)</label>
              <div className="flex flex-wrap gap-2">
                {availableStyles.map(style => (
                   <button 
                     type="button" 
                     key={style}
                     onClick={() => toggleStyle(style)}
                     className={`px-4 py-2 rounded-full text-sm font-medium transition-all border shadow-sm ${styles.includes(style) ? 'bg-brand-600 text-white border-brand-600 scale-105' : 'bg-white text-gray-600 border-gray-200 hover:border-brand-300 hover:bg-brand-50'}`}
                   >
                     {style}
                   </button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <label className="text-sm font-semibold text-gray-700">Trip budget currency
                <select name="currency_code" required value={formData.currency_code} onChange={handleChange} className="block w-full border border-gray-200 rounded-xl p-3 mt-1">
                  {CURRENCIES.map(code => <option key={code} value={code}>{code}</option>)}
                </select>
              </label>
              <label className="text-sm font-semibold text-gray-700">Group budget (estimated)
                <input name="budget" type="number" min="0" max="1000000000" step="1" required value={formData.budget} onChange={handleChange} className="block w-full border border-gray-200 rounded-xl p-3 mt-1" />
              </label>
              <p className="text-xs text-gray-500">Choose the currency yourself; no automatic exchange rates or real price quotes.</p>
            </div>

            <button type="submit" disabled={loading} className="w-full bg-brand-900 hover:bg-brand-950 text-white font-black py-4 rounded-xl transition-all hover:shadow-2xl hover:-translate-y-1 disabled:opacity-70 mt-4 flex justify-center items-center gap-2 text-lg uppercase tracking-wide">
              {loading ? 'Saving trip...' : 'Create trip'}
            </button>
          </form>
        </div>
      </div>

      {/* Right Image Side (Split Screen) */}
      <div className="hidden lg:flex lg:w-[45%] relative bg-gray-900 overflow-hidden flex-col justify-end p-16 sticky top-16 h-[calc(100vh-4rem)]">
        <img 
          src="https://images.unsplash.com/photo-1436491865332-7a61a109cc05?q=80&w=2000&auto=format&fit=crop" 
          alt="Travel Inspiration" 
          className="absolute inset-0 w-full h-full object-cover opacity-60 hover:scale-105 transition-transform duration-1000" 
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent"></div>
        
        <div className="relative z-10 mb-8">
          <div className="bg-white/20 backdrop-blur-md border border-white/30 text-white text-sm font-bold px-4 py-2 rounded-full inline-block mb-6 shadow-lg">
            Plan with confidence
          </div>
          <h2 className="text-5xl font-extrabold text-white mb-6 leading-tight drop-shadow-lg">Make your next journey your own.</h2>
          <p className="text-xl text-gray-200 drop-shadow-md">Save your trip details first, then choose places, verify routes, and build a realistic schedule.</p>
        </div>
      </div>
    </div>
  );
}
