import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays, MapPin, Wallet, Route } from 'lucide-react';

const landscape = 'https://images.unsplash.com/photo-1501785888041-af3ef285b470?q=85&w=2000&auto=format&fit=crop';

const features = [
  [MapPin, 'Discover places', 'Find attractions, parks and museums at your destination.'],
  [Route, 'Map your route', 'Estimate distances and travel times between your stops.'],
  [CalendarDays, 'Plan each day', 'Organize visits and make room for the journey.'],
  [Wallet, 'Track expenses', 'Keep your budget and actual spending together.'],
];

export default function Landing() {
  return (
    <div className="min-h-screen bg-[#faf9f6] text-[#222b27]">
      <header className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 sm:px-10 py-5">
        <a href="/" aria-label="TravelLoop home" className="flex items-center gap-2 font-bold text-xl tracking-tight">
          <img src="/favicon.svg" alt="" className="h-8 w-8" />
          <span>TravelLoop<span className="text-emerald-700"> AI</span></span>
        </a>
        <nav aria-label="Main navigation" className="flex items-center gap-5 sm:gap-8 text-sm font-medium">
          <a href="#features" className="hidden sm:block hover:text-emerald-700">How it works</a>
          <Link to="/login" className="rounded-md border border-[#a3aca4] px-4 py-2 hover:bg-emerald-50">Sign in</Link>
        </nav>
      </header>
      <main>
        <section className="relative isolate mx-auto max-w-7xl overflow-hidden bg-[#29433b] text-white sm:rounded-md sm:mx-6 lg:mx-auto min-h-[480px] md:min-h-[560px] flex items-center">
          <img src={landscape} alt="Boats on a lake surrounded by mountains" className="absolute inset-0 h-full w-full object-cover object-center -z-20" fetchPriority="high" />
          <div className="absolute inset-0 -z-10 bg-gradient-to-r from-black/75 via-black/40 to-black/10" />
          <div className="max-w-2xl px-6 py-16 sm:py-24 sm:px-12 md:px-20">
            <h1 className="text-[2.9rem] leading-[1.08] sm:text-6xl lg:text-7xl font-semibold tracking-tight">Plan the trip.<br/>Enjoy the journey.</h1>
            <p className="mt-6 max-w-md text-base sm:text-lg leading-relaxed text-white/95">Find places to visit, map your route and plan each day. Keep track of the details, and spend more time on the trip.</p>
            <Link to="/login" className="mt-8 inline-flex items-center gap-3 rounded-md px-6 py-3.5 bg-white font-semibold text-[#234638] hover:bg-[#edf5ee]">Start planning <ArrowRight className="w-5 h-5" /></Link>
          </div>
        </section>
        <section id="features" className="mx-auto max-w-7xl px-5 sm:px-10 py-12 sm:py-16">
          <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight mb-8">Everything you need to plan a trip</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-7">
            {features.map(([Icon,title,body]) => (
              <article key={title} className="border-t border-[#d7dbd4] pt-5">
                <Icon className="w-6 h-6 text-emerald-800 mb-3" />
                <h3 className="font-semibold text-lg">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-[#626c64]">{body}</p>
              </article>
            ))}
          </div>
        </section>
      </main>
      <footer className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 border-t border-[#d7dbd4] px-5 sm:px-10 py-6 text-sm text-[#626c64]">
        <span>TravelLoop AI</span>
        <span>Plan details are estimates; confirm before travelling.</span>
      </footer>
    </div>
  );
}
