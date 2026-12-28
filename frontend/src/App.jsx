import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useState, useEffect, lazy, Suspense } from 'react';
import { supabase } from './services/supabase';

// Pages
import Auth from './pages/Auth';
import Landing from './pages/Landing';
const Dashboard = lazy(() => import('./pages/Dashboard'));
const CreateTrip = lazy(() => import('./pages/CreateTrip'));
const TripDetails = lazy(() => import('./pages/TripDetails'));
const Community = lazy(() => import('./pages/Community'));
const Profile = lazy(() => import('./pages/Profile'));
import Navbar from './components/Navbar';

function App() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active=true;
    supabase.auth.getSession().then(({data}) => {if(active)setSession(data?.session||null);})
      .catch(()=>{if(active)setSession(null);}).finally(()=>{if(active)setLoading(false);});

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });
    return () => { active=false; subscription.unsubscribe(); };
  }, []);

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center bg-gray-50">Loading...</div>;
  }

  return (
    <BrowserRouter>
      <div className="min-h-screen bg-slate-50 font-sans text-gray-900 relative overflow-x-hidden selection:bg-brand-200 selection:text-brand-900">
        {/* Global Background Blobs */}
        <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
           <div className="absolute top-[-10%] left-[-10%] w-[40rem] h-[40rem] bg-brand-300 rounded-full mix-blend-multiply filter blur-3xl opacity-30 animate-blob"></div>
           <div className="absolute top-[-10%] right-[-10%] w-[40rem] h-[40rem] bg-teal-300 rounded-full mix-blend-multiply filter blur-3xl opacity-30 animate-blob animation-delay-2000"></div>
           <div className="absolute bottom-[-20%] left-[20%] w-[40rem] h-[40rem] bg-purple-300 rounded-full mix-blend-multiply filter blur-3xl opacity-30 animate-blob animation-delay-4000"></div>
        </div>

        <div className="relative z-10 flex flex-col min-h-screen">
          {session && <Navbar />}
          <main className="flex-1">
            <Suspense fallback={<div className="p-8 text-center" role="status">Loading page…</div>}>
            <Routes>
              <Route path="/" element={!session ? <Landing /> : <Navigate to="/dashboard" replace />} />
              <Route path="/login" element={!session ? <Auth /> : <Navigate to="/dashboard" replace />} />
              <Route path="/dashboard" element={session ? <Dashboard session={session} /> : <Navigate to="/login" replace />} />
              <Route path="/community" element={session ? <Community session={session} /> : <Navigate to="/login" replace />} />
              <Route path="/profile" element={session ? <Profile session={session} /> : <Navigate to="/login" replace />} />
              <Route path="/create-trip" element={session ? <CreateTrip session={session} /> : <Navigate to="/login" replace />} />
              <Route path="/trip/:id" element={session ? <TripDetails session={session} /> : <Navigate to="/login" replace />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            </Suspense>
          </main>
        </div>
      </div>
    </BrowserRouter>
  );
}

export default App;
