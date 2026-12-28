import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays, Compass, MapPin, Wallet, Route } from 'lucide-react';

export default function Landing() {
  return <div className="min-h-screen bg-[#f8faf9] text-slate-900">
    <header className="max-w-6xl mx-auto px-5 sm:px-8 py-5 flex items-center justify-between gap-4">
      <a href="/" aria-label="TravelLoop home" className="flex items-center gap-2 text-xl font-extrabold tracking-tight text-emerald-900"><img src="/favicon.svg" alt="" className="h-8 w-8"/>TravelLoop<span className="text-emerald-600">AI</span></a>
      <Link to="/login" className="rounded-xl border border-emerald-200 bg-white px-5 py-2.5 text-sm font-semibold text-emerald-800 hover:bg-emerald-50">Sign in</Link>
    </header>
    <section className="max-w-6xl mx-auto grid lg:grid-cols-[1.03fr_.97fr] items-center gap-10 px-5 sm:px-8 py-12 sm:py-20">
      <div>
        <p className="text-xs font-bold uppercase tracking-[.24em] text-emerald-700 mb-5">Your travel workspace</p>
        <h1 className="text-5xl sm:text-6xl lg:text-7xl leading-[1.06] tracking-tight font-extrabold">Plan the trip.<br/><span className="text-emerald-700">Enjoy the journey.</span></h1>
        <p className="text-lg leading-relaxed text-slate-600 max-w-lg mt-6">TravelLoop AI brings destination discovery, road routes, day-by-day planning and expense tracking together in one place.</p>
        <div className="flex flex-wrap gap-3 mt-8">
          <Link to="/login" className="flex items-center gap-2 rounded-2xl bg-emerald-800 px-6 py-3.5 text-white font-semibold shadow-lg hover:bg-emerald-900">Start planning <ArrowRight className="h-5 w-5"/></Link>
          <a href="#features" className="rounded-2xl border bg-white border-slate-200 px-6 py-3.5 font-semibold hover:bg-slate-50">Explore features</a>
        </div>
        <p className="text-sm text-slate-500 mt-5">Plan at your own pace. Confirm travel details before you go.</p>
      </div>
      <div className="relative overflow-hidden rounded-[2rem] bg-emerald-950 text-white p-6 sm:p-8 shadow-xl min-h-[390px]">
        <div className="absolute inset-0 opacity-10" style={{backgroundImage:'linear-gradient(#fff 1px,transparent 1px),linear-gradient(90deg,#fff 1px,transparent 1px)',backgroundSize:'38px 38px'}}/>
        <div className="relative">
          <div className="flex items-center justify-between"><span className="text-sm font-semibold text-emerald-200">Your planning journey</span><Compass className="w-6 h-6 text-emerald-300"/></div>
          <svg viewBox="0 0 430 210" className="w-full h-auto mt-5" role="img" aria-label="Illustrative journey connecting destinations and a return route">
            <path d="M24 147 C95 147 81 50 176 52 S232 172 302 148 S380 106 407 46" fill="none" stroke="#34d399" strokeWidth="6" strokeLinecap="round" strokeDasharray="12 10"/>
            {[[24,147],[176,52],[302,148],[407,46]].map(([x,y],i)=><g key={i}><circle cx={x} cy={y} r="15" fill="#064e3b" stroke="#a7f3d0" strokeWidth="3"/><circle cx={x} cy={y} r="5" fill="#a7f3d0"/></g>)}
          </svg>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-white/10 border border-white/15 p-4"><MapPin className="text-emerald-300 h-5 w-5 mb-2"/><b>Discover</b><p className="text-sm text-emerald-100/70">Explore real places</p></div>
            <div className="rounded-xl bg-white/10 border border-white/15 p-4"><CalendarDays className="text-emerald-300 h-5 w-5 mb-2"/><b>Organize</b><p className="text-sm text-emerald-100/70">Plan every day</p></div>
          </div>
          <p className="text-xs text-emerald-100/60 mt-4">Illustrative planning overview</p>
        </div>
      </div>
    </section>
    <section id="features" className="border-y border-slate-200 bg-white py-14 sm:py-20">
      <div className="max-w-6xl mx-auto px-5 sm:px-8">
        <h2 className="text-3xl sm:text-4xl font-bold tracking-tight mb-7">Everything you need to plan a trip</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            [MapPin,'Find places','Search mapped attractions, parks, museums and more.'],
            [Route,'Map your route','Compare route distance and estimated travel time.'],
            [CalendarDays,'Build a day plan','Arrange your stops, check hours and allow time to return.'],
            [Wallet,'Track expenses','Keep your planned group budget separate from actual spending.']
          ].map(([Icon,title,body])=><article key={title} className="rounded-2xl border border-slate-200 p-5 bg-slate-50"><Icon className="h-6 w-6 text-emerald-700 mb-4"/><h3 className="font-bold text-lg">{title}</h3><p className="text-sm leading-relaxed text-slate-600 mt-2">{body}</p></article>)}
        </div>
      </div>
    </section>
    <footer className="max-w-6xl mx-auto px-5 sm:px-8 py-8 flex flex-wrap gap-3 justify-between text-sm text-slate-500"><span>TravelLoop AI · Travel planning made practical.</span><Link to="/login" className="font-semibold text-emerald-700">Sign in to your trips</Link></footer>
  </div>;
}
