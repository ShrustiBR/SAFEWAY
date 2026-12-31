import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight, Bot, Building2, Camera, Clock, Lightbulb, Mail, MapPinned, MoonStar, Route as RouteIcon, ShieldCheck,
  Siren, Store, TriangleAlert, Users, Mic, Share2, Globe,
} from 'lucide-react'
import Logo from '../components/Logo'
import { useAuth } from '../hooks/useAuth'

// Illustrative preview only (static artwork, not live data) – labelled as such.
const PREVIEW = [
  { id: 'a', name: 'Route A · via main road', score: 78, time: '12 min', open: 18, gaps: 0, color: '#00C853',
    d: 'M70 330 C 140 300, 160 250, 230 240 S 360 200, 420 160 S 520 90, 560 70' },
  { id: 'b', name: 'Route B · shortest', score: 27, time: '10 min', open: 3, gaps: 2, color: '#FF1744',
    d: 'M70 330 C 160 340, 250 330, 300 280 S 420 200, 470 140 S 540 80, 560 70' },
  { id: 'c', name: 'Route C · balanced', score: 56, time: '11 min', open: 9, gaps: 1, color: '#FFD600',
    d: 'M70 330 C 90 260, 140 200, 220 190 S 380 150, 450 110 S 530 70, 560 70' },
]

function MapPreview() {
  const [sel, setSel] = useState('a')
  const dots = [[180, 255, '#B388FF'], [250, 236, '#B388FF'], [330, 214, '#B388FF'], [395, 172, '#00C853'], [480, 118, '#FF9100'], [300, 300, '#2979FF'], [210, 200, '#FF1744']]
  return (
    <div className="card overflow-hidden relative">
      <div className="absolute top-3 left-3 z-10 chip bg-bg/80 text-muted">Illustrative preview</div>
      <svg viewBox="0 0 620 400" className="w-full h-auto block bg-[#0d151d]" role="img" aria-label="Illustration of three route options with different Night Activity Scores">
        <defs><pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#1d2c3a" strokeWidth="1" /></pattern></defs>
        <rect width="620" height="400" fill="url(#grid)" />
        {[[0, 120, 620, 150], [0, 260, 620, 300], [150, 0, 190, 400], [420, 0, 380, 400]].map(([x1, y1, x2, y2], i) => (
          <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#243646" strokeWidth="14" strokeLinecap="round" />
        ))}
        {PREVIEW.map((r) => (
          <path key={r.id} d={r.d} fill="none" stroke={r.id === sel ? r.color : '#5b6f82'} strokeWidth={r.id === sel ? 8 : 4}
            strokeLinecap="round" opacity={r.id === sel ? 1 : 0.55} className="transition-all duration-300 cursor-pointer" onClick={() => setSel(r.id)} />
        ))}
        {dots.map(([x, y, c], i) => <circle key={i} cx={x} cy={y} r="7" fill={c} stroke="#fff" strokeWidth="2" />)}
        <circle cx="70" cy="330" r="10" fill="#20C997" stroke="#fff" strokeWidth="3" />
        <circle cx="560" cy="70" r="10" fill="#FF1744" stroke="#fff" strokeWidth="3" />
      </svg>
      <div className="grid sm:grid-cols-3 gap-2 p-3 bg-panel">
        {PREVIEW.map((r) => (
          <button key={r.id} onMouseEnter={() => setSel(r.id)} onClick={() => setSel(r.id)}
            className={`text-left rounded-xl p-3 border transition ${sel === r.id ? 'border-accent bg-accent/10' : 'border-line/60 bg-bg/40'}`}>
            <div className="flex items-center justify-between"><span className="text-xs font-semibold truncate">{r.name}</span>
              <span className="text-sm font-black rounded-lg px-1.5 text-[#0b1117]" style={{ background: r.color }}>{r.score}</span></div>
            <div className="text-[11px] text-muted mt-1">{r.time} · {r.open} open · {r.gaps} dark gap{r.gaps === 1 ? '' : 's'}</div>
          </button>
        ))}
      </div>
    </div>
  )
}

const FEATURES = [
  { icon: MoonStar, title: 'Night Activity Score', text: 'Every route is cut into ~100 m segments and scored on open venues, lighting, road type, help points, transit and mapped CCTV.' },
  { icon: Lightbulb, title: 'Dark-gap detection', text: 'Finds long stretches with no open venue, lighting evidence or main road – and penalises them, even if shops cluster elsewhere.' },
  { icon: Clock, title: 'Opening-hours aware', text: 'A shop that closed at 9 pm gives no benefit at 11 pm. Closed venues are filtered out for your departure time.' },
  { icon: Siren, title: 'Hold-to-activate SOS', text: 'Alert chosen contacts with your live location. Real SMS when configured – a clearly labelled simulation when not.' },
  { icon: Share2, title: 'Live journey sharing', text: 'Send a tracking link, get check-in reminders and gentle route-deviation prompts that never assume the worst.' },
  { icon: Building2, title: 'Safe Stop Finder', text: 'Nearest hospitals, police, open pharmacies and verified partner businesses with distance, hours and a call button.' },
  { icon: TriangleAlert, title: 'Community reports', text: 'Flag broken streetlights or isolated streets. Reports are moderated, confirmed by others and expire automatically.' },
  { icon: Bot, title: 'AI Safety Assistant', text: 'Ask "why this route?" or "where is the nearest hospital?" – answers come only from the app\'s actual data.' },
]

export default function Landing() {
  const { user } = useAuth()
  const cta = user ? '/app/navigate' : '/register'
  return (
    <div className="min-h-full bg-bg">
      <header className="sticky top-0 z-30 bg-bg/80 backdrop-blur border-b border-line/40">
        <div className="max-w-6xl mx-auto flex items-center justify-between px-5 h-16">
          <Logo />
          <nav className="hidden md:flex gap-7 text-sm text-muted">
            <a href="#features" className="hover:text-ink">Features</a><a href="#how" className="hover:text-ink">How it works</a>
            <a href="#score" className="hover:text-ink">Night Score</a><a href="#emergency" className="hover:text-ink">Emergency</a><a href="#about" className="hover:text-ink">About</a>
          </nav>
          <div className="flex gap-2">
            {user ? <Link to="/app" className="btn-primary">Open app</Link> : (<>
              <Link to="/login" className="btn-ghost">Log in</Link><Link to="/register" className="btn-primary hidden sm:inline-flex">Get started</Link></>)}
          </div>
        </div>
      </header>

      <section className="relative overflow-hidden">
        <div className="absolute -top-40 -right-40 h-[520px] w-[520px] rounded-full bg-accent/20 blur-3xl" />
        <div className="absolute top-40 -left-40 h-[420px] w-[420px] rounded-full bg-info/10 blur-3xl" />
        <div className="relative max-w-6xl mx-auto px-5 pt-14 pb-20 grid lg:grid-cols-2 gap-12 items-center">
          <div className="animate-rise">
            <span className="chip bg-accent/15 text-accent mb-5"><ShieldCheck className="h-3.5 w-3.5" />Navigate Smarter. Travel with Confidence.</span>
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold leading-[1.05] tracking-tight">
              Your Journey.<br />Your Safety.<br /><span className="text-accent">Your Choice.</span>
            </h1>
            <p className="mt-5 text-lg text-muted max-w-xl">
              SAFEWAY compares night-time routes by the environment around them — open shops, street lighting, main roads,
              help points and dark gaps — so you can see the trade-off between two extra minutes and a busier, better-lit street.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to={cta} className="btn-primary px-6 py-3.5 text-base"><RouteIcon className="h-5 w-5" />Find Safer Routes<ArrowRight className="h-4 w-4" /></Link>
              <a href="#how" className="btn-ghost px-6 py-3.5 text-base">How it works</a>
            </div>
            <p className="mt-5 text-xs text-muted max-w-md">Scores estimate mapped environmental indicators from OpenStreetMap. No route is ever presented as guaranteed safe.</p>
          </div>
          <MapPreview />
        </div>
      </section>

      <section id="features" className="max-w-6xl mx-auto px-5 py-20">
        <h2 className="text-3xl font-extrabold">Built for the walk home at 11 pm</h2>
        <p className="text-muted mt-2 max-w-2xl">Traditional maps optimise for minutes. SAFEWAY adds the environment back into the decision.</p>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-10">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <div key={title} className="card p-5 hover:-translate-y-1 transition">
              <span className="grid place-items-center h-11 w-11 rounded-xl bg-accent/15 text-accent mb-4"><Icon className="h-5 w-5" /></span>
              <h3 className="font-bold">{title}</h3><p className="text-sm text-muted mt-1.5 leading-relaxed">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="how" className="bg-panel/50 border-y border-line/40">
        <div className="max-w-6xl mx-auto px-5 py-20">
          <h2 className="text-3xl font-extrabold">How it works</h2>
          <div className="grid md:grid-cols-4 gap-5 mt-10">
            {[
              [MapPinned, 'Set start & destination', 'Use your GPS location (with permission) or search any address.'],
              [RouteIcon, 'Get up to 3 routes', 'Real routing from OSRM on OpenStreetMap roads, walking or driving.'],
              [MoonStar, 'Each route is scored', 'Segment-by-segment Night Activity Score for your departure time.'],
              [ShieldCheck, 'You choose', 'Compare time, distance, dark gaps and data confidence side by side.'],
            ].map(([Icon, t, d], i) => (
              <div key={t} className="relative">
                <span className="text-6xl font-black text-accent/15 absolute -top-6 -left-1">{i + 1}</span>
                <div className="relative card p-5"><Icon className="h-6 w-6 text-accent mb-3" /><h3 className="font-bold">{t}</h3><p className="text-sm text-muted mt-1">{d}</p></div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="score" className="max-w-6xl mx-auto px-5 py-20 grid lg:grid-cols-2 gap-10 items-center">
        <div>
          <h2 className="text-3xl font-extrabold">The Night Activity Score</h2>
          <p className="text-muted mt-3 leading-relaxed">A transparent, deterministic 0–100 score. Twenty open shops in one cluster followed by a long unlit stretch can score
            <b className="text-ink"> lower</b> than fewer shops spread evenly along the way — because the engine measures <b className="text-ink">spatial distribution</b>, not just counts.</p>
          <ul className="mt-6 space-y-2.5 text-sm">
            {[[Store, 'Open establishments at your departure time'], [Lightbulb, 'Street lamps & lit roads'], [RouteIcon, 'Main roads vs isolated lanes'],
              [Building2, 'Hospitals, police, pharmacies, 24/7 fuel'], [Users, 'Public transport points'], [Camera, 'Publicly mapped CCTV (never a guarantee)']].map(([I, t]) => (
              <li key={t} className="flex items-center gap-2.5"><I className="h-4 w-4 text-accent" />{t}</li>
            ))}
          </ul>
        </div>
        <div className="card p-6">
          <p className="text-xs font-semibold text-muted uppercase tracking-wider mb-3">Colour is always paired with a label</p>
          {[['#00C853', '70–100', 'Strong indicators'], ['#FFD600', '50–69', 'Moderate indicators'], ['#FF9100', '30–49', 'Caution / limited data'], ['#FF1744', '0–29', 'Low indicators or reported concerns']].map(([c, r, l]) => (
            <div key={l} className="flex items-center gap-3 py-2.5 border-b border-line/40 last:border-0">
              <span className="h-4 w-12 rounded-full" style={{ background: c }} /><span className="font-mono text-sm w-16">{r}</span><span className="text-sm">{l}</span>
            </div>
          ))}
          <p className="text-xs text-muted mt-4">Missing data (e.g. no lamps mapped) is excluded and shown — never guessed. Every route card shows its data confidence.</p>
        </div>
      </section>

      <section id="emergency" className="max-w-6xl mx-auto px-5 pb-20">
        <div className="card p-8 sm:p-10 bg-gradient-to-br from-danger/15 to-panel border-danger/40 grid md:grid-cols-[auto,1fr] gap-8 items-center">
          <div className="grid place-items-center h-36 w-36 rounded-full bg-danger text-white shadow-glow mx-auto"><span className="text-3xl font-black tracking-widest">SOS</span></div>
          <div>
            <h2 className="text-3xl font-extrabold">Help is one long-press away</h2>
            <p className="text-muted mt-2">Hold the SOS button for two seconds to alert your chosen contacts with your location and live-tracking link.
              Record audio only when <i>you</i> start it. Call 112 in one tap. Automatic check-ins escalate only on the rules you set.</p>
            <div className="flex flex-wrap gap-2 mt-4 text-xs">{[[Siren, 'Hold-to-activate'], [Mic, 'User-started recording'], [Share2, 'Live location link'], [Clock, 'Check-in escalation']].map(([I, t]) => (
              <span key={t} className="chip bg-bg/60 text-ink normal-case tracking-normal font-semibold"><I className="h-3.5 w-3.5 text-danger" />{t}</span>))}</div>
          </div>
        </div>
      </section>

      <section id="about" className="bg-panel/50 border-t border-line/40">
        <div className="max-w-4xl mx-auto px-5 py-16 text-center">
          <h2 className="text-2xl font-extrabold">About SAFEWAY</h2>
          <p className="text-muted mt-3 leading-relaxed">A hackathon prototype on women's safety. It uses open data — OpenStreetMap, OSRM routing and Open-Meteo weather — and is honest about
            what open data cannot know. It supports informed decisions; it does not replace emergency services or personal judgement.</p>
          <Link to={cta} className="btn-primary mt-7 px-6 py-3">Start planning<ArrowRight className="h-4 w-4" /></Link>
        </div>
      </section>

      <footer className="border-t border-line/40">
        <div className="max-w-6xl mx-auto px-5 py-10 grid sm:grid-cols-3 gap-6 text-sm">
          <div><Logo /><p className="text-muted mt-3 text-xs">Navigate Smarter. Travel with Confidence.</p></div>
          <div><p className="font-semibold mb-2">Privacy</p><p className="text-muted text-xs leading-relaxed">Location is used only with your permission and shared only when you choose. Journey trails are deleted after the retention period; you can delete your account and data at any time.</p></div>
          <div><p className="font-semibold mb-2">Contact</p>
            <p className="text-muted text-xs flex items-center gap-1.5"><Mail className="h-3.5 w-3.5" />team@safeway.example</p>
            <p className="text-muted text-xs flex items-center gap-1.5 mt-1"><Globe className="h-3.5 w-3.5" />Map data © OpenStreetMap contributors</p>
            <p className="text-muted text-xs mt-2">In an emergency in India call <b className="text-ink">112</b> · Women helpline <b className="text-ink">1091</b></p></div>
        </div>
      </footer>
    </div>
  )
}
