import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  Bot, Building2, Compass, Home, LogOut, Map as MapIcon, Menu, Moon, Navigation, Settings, Siren, Sun, TriangleAlert, Users, X,
  Clock, CheckCircle2, Route as RouteIcon,
} from 'lucide-react'
import Logo from '../components/Logo'
import { Alert, Modal } from '../components/ui'
import { useAuth } from '../hooks/useAuth'
import { useJourney } from '../hooks/useJourney'
import { km, mins } from '../safety/format'

export const NAV = [
  { to: '/app', label: 'Dashboard', icon: Home, end: true },
  { to: '/app/navigate', label: 'Find Safer Routes', icon: Navigation },
  { to: '/app/map', label: 'Safety Map', icon: MapIcon },
  { to: '/app/journey', label: 'Live Journey', icon: Compass },
  { to: '/app/emergency', label: 'Emergency', icon: Siren, danger: true },
  { to: '/app/contacts', label: 'Contacts', icon: Users },
  { to: '/app/reports', label: 'Community Reports', icon: TriangleAlert },
  { to: '/app/assistance', label: 'Assistance Network', icon: Building2 },
  { to: '/app/assistant', label: 'AI Assistant', icon: Bot },
  { to: '/app/settings', label: 'Profile & Settings', icon: Settings },
]

function NavItem({ item, onClick }) {
  const Icon = item.icon
  return (
    <NavLink to={item.to} end={item.end} onClick={onClick}
      className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
        isActive ? (item.danger ? 'bg-danger text-white' : 'bg-accent/15 text-accent') : item.danger ? 'text-danger hover:bg-danger/10' : 'text-muted hover:text-ink hover:bg-panel2'}`}>
      <Icon className="h-[18px] w-[18px]" />{item.label}
    </NavLink>
  )
}

function EscalationBody({ esc }) {
  if (esc.error) return <Alert kind="error">Escalation failed: {esc.error}. Call your contacts directly.</Alert>
  const live = esc.delivery_mode && esc.delivery_mode !== 'simulation'
  const sent = (esc.notifications || []).filter((n) => n.status === 'sent').length
  return (
    <Alert kind={live ? 'warning' : 'info'} title={live ? `Trusted contacts alerted by ${esc.delivery_mode === 'whatsapp' ? 'WhatsApp' : 'SMS'}` : 'SIMULATION – no message was sent'}>
      Missed check-ins reached your escalation limit. {live ? `${sent} message(s) accepted by Twilio.` : 'No messaging provider is configured. Open Emergency to send the alert yourself.'}
    </Alert>
  )
}

function JourneyModals() {
  const j = useJourney()
  const nav = useNavigate()
  const [secs, setSecs] = useState(null)
  const deadline = j.checkin.open ? j.checkin.deadline : null
  useEffect(() => {
    if (!deadline) return undefined
    const tick = () => setSecs(Math.max(0, Math.round((deadline - Date.now()) / 1000)))
    tick()
    const t = setInterval(tick, 500)
    return () => clearInterval(t)
  }, [deadline])
  return (
    <>
      <Modal open={j.checkin.open} dismissable={false} title="Safety check-in">
        <p className="text-sm text-muted mb-1">Are you OK? Confirm to continue your journey.</p>
        {j.checkin.missed > 0 && <Alert kind="warning" className="my-2">You missed {j.checkin.missed} check-in(s). Your contacts will be alerted if this continues.</Alert>}
        <p className="text-4xl font-black text-center my-4" aria-live="polite">{secs ?? 60}s</p>
        <div className="grid gap-2">
          <button className="btn-primary py-3.5 text-base" onClick={j.confirmCheckin}><CheckCircle2 className="h-5 w-5" />I'm OK</button>
          <button className="btn-danger" onClick={() => { j.confirmCheckin(); nav('/app/emergency') }}><Siren className="h-4 w-4" />I need help</button>
        </div>
      </Modal>

      <Modal open={!!j.checkin.escalated} onClose={() => j.setCheckin((c) => ({ ...c, escalated: null }))} title="Check-in escalation" tone="danger">
        {j.checkin.escalated && <EscalationBody esc={j.checkin.escalated} />}
        <button className="btn-danger w-full mt-3" onClick={() => { j.setCheckin((c) => ({ ...c, escalated: null })); nav('/app/emergency') }}>Open Emergency</button>
      </Modal>

      <Modal open={j.deviation.open} dismissable={false} title="You've left the selected route">
        <p className="text-sm text-muted mb-4">You are about {km(j.live.offRoute)} away from your route. Was this change intentional?</p>
        <div className="grid gap-2">
          <button className="btn-primary" onClick={() => { j.answerDeviation('deviation_ok'); j.requestReroute(); nav('/app/navigate') }}><RouteIcon className="h-4 w-4" />Yes – find a new route from here</button>
          <button className="btn-ghost" onClick={() => j.answerDeviation('deviation_ok')}>Yes – continue without rerouting</button>
          <button className="btn-ghost" onClick={() => { j.answerDeviation('deviation_ok'); j.requestCheckinNow() }}><Clock className="h-4 w-4" />Start a safety check-in</button>
          <button className="btn-danger" onClick={() => { j.answerDeviation('deviation_help'); nav('/app/emergency') }}><Siren className="h-4 w-4" />No – I need help</button>
        </div>
      </Modal>

      <Modal open={j.arrival.open} onClose={j.dismissArrival} title="Arrived?">
        <p className="text-sm text-muted mb-4">You're near {j.journey?.dest_label || 'your destination'}. Confirm to end the journey{j.journey?.sharing_active ? ' and tell your contacts you arrived' : ''}.</p>
        <div className="grid gap-2">
          <button className="btn-primary" onClick={async () => { j.dismissArrival(); await j.completeJourney(); nav('/app') }}><CheckCircle2 className="h-4 w-4" />Yes, I've arrived</button>
          <button className="btn-ghost" onClick={j.dismissArrival}>Not yet</button>
        </div>
      </Modal>
    </>
  )
}

export default function AppLayout() {
  const { user, logout, theme, setTheme } = useAuth()
  const { journey, live } = useJourney()
  const [more, setMore] = useState(false)
  const loc = useLocation()
  const nav = useNavigate()
  const isMapPage = ['/app/navigate', '/app/map', '/app/journey'].includes(loc.pathname)

  return (
    <div className="h-full flex">
      {/* desktop sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-line/60 bg-panel/70 backdrop-blur p-4">
        <NavLink to="/" className="px-2 pb-5"><Logo /></NavLink>
        <nav className="flex-1 space-y-1 overflow-y-auto scrollbar-thin">{NAV.map((n) => <NavItem key={n.to} item={n} />)}</nav>
        <div className="mt-4 border-t border-line/60 pt-4 space-y-2">
          <button className="btn-ghost w-full justify-start" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}{theme === 'dark' ? 'Light mode' : 'Dark mode'}
          </button>
          <div className="flex items-center gap-2 px-1">
            <span className="grid place-items-center h-9 w-9 rounded-full bg-accent/20 text-accent font-bold">{user?.full_name?.[0]?.toUpperCase()}</span>
            <div className="min-w-0 flex-1"><p className="text-sm font-semibold truncate">{user?.full_name}</p><p className="text-xs text-muted truncate">{user?.email}</p></div>
            <button onClick={() => { logout(); nav('/') }} className="p-2 rounded-lg hover:bg-panel2 text-muted" aria-label="Log out"><LogOut className="h-4 w-4" /></button>
          </div>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        {/* mobile header */}
        <header className="lg:hidden flex items-center justify-between px-4 h-14 border-b border-line/60 bg-panel/80 backdrop-blur z-20">
          <NavLink to="/app"><Logo /></NavLink>
          <button className="p-2 rounded-lg hover:bg-panel2" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label="Toggle theme">
            {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </button>
        </header>

        {journey && loc.pathname !== '/app/journey' && (
          <button onClick={() => nav('/app/journey')} className="flex items-center gap-3 bg-accent text-[#06231a] px-4 py-2 text-sm font-semibold">
            <Compass className="h-4 w-4" /> Journey active to {journey.dest_label || 'destination'}
            <span className="ml-auto">{live.remaining != null ? `${km(live.remaining)} left` : mins(journey.duration_s)}</span>
          </button>
        )}

        <main className={`flex-1 min-h-0 ${isMapPage ? 'relative' : 'overflow-y-auto scrollbar-thin pb-[72px] lg:pb-0'}`}>
          <Outlet />
        </main>

        {/* mobile bottom nav */}
        <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-panel/95 backdrop-blur border-t border-line/60 pb-safe">
          <div className="grid grid-cols-5 h-[68px]">
            {[NAV[0], NAV[1], null, NAV[2]].map((n, i) => n ? (
              <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `flex flex-col items-center justify-center gap-1 text-[11px] font-semibold ${isActive ? 'text-accent' : 'text-muted'}`}>
                <n.icon className="h-5 w-5" />{n.label.replace('Find Safer Routes', 'Routes')}
              </NavLink>
            ) : (
              <NavLink key="sos" to="/app/emergency" className="flex items-center justify-center" aria-label="Emergency SOS">
                <span className="-mt-7 grid place-items-center h-16 w-16 rounded-full bg-danger text-white font-black shadow-glow ring-4 ring-bg">SOS</span>
              </NavLink>
            ))}
            <button onClick={() => setMore(true)} className="flex flex-col items-center justify-center gap-1 text-[11px] font-semibold text-muted"><Menu className="h-5 w-5" />More</button>
          </div>
        </nav>
      </div>

      {more && (
        <div className="lg:hidden fixed inset-0 z-50 bg-black/60" onClick={() => setMore(false)}>
          <div className="absolute bottom-0 inset-x-0 card rounded-b-none p-4 pb-8 animate-rise" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-3"><p className="font-bold">Menu</p><button onClick={() => setMore(false)} aria-label="Close"><X className="h-5 w-5" /></button></div>
            <div className="grid grid-cols-2 gap-1">{NAV.slice(3).map((n) => <NavItem key={n.to} item={n} onClick={() => setMore(false)} />)}</div>
            <button className="btn-ghost w-full mt-3" onClick={() => { logout(); nav('/') }}><LogOut className="h-4 w-4" />Log out</button>
          </div>
        </div>
      )}
      <JourneyModals />
    </div>
  )
}
