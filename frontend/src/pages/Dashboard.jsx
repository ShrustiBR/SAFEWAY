import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, Building2, Car, Clock, CloudSun, Compass, Footprints, History, MoonStar, Navigation, Siren, Sun, TriangleAlert, Users } from 'lucide-react'
import PlaceSearch from '../navigation/PlaceSearch'
import SafeStops from '../emergency/SafeStops'
import { Alert, Card, Empty, SectionTitle, Segmented, Spinner, ScoreBadge } from '../components/ui'
import { useAuth } from '../hooks/useAuth'
import { useGeolocation } from '../hooks/useGeolocation'
import { useJourney } from '../hooks/useJourney'
import { useContacts } from '../contacts/ContactsManager'
import { api, qs } from '../services/api'
import { ago, dateTime, km, mins, reportLabel } from '../safety/format'

export default function Dashboard() {
  const { user, prefs } = useAuth()
  const geo = useGeolocation()
  const { journey, live } = useJourney()
  const { contacts, status: cStatus } = useContacts()
  const nav = useNavigate()
  const [dest, setDest] = useState(null)
  const [origin, setOrigin] = useState(null)
  useEffect(() => { if (geo.position) setOrigin(geo.position) }, [geo.position])
  const [mode, setMode] = useState(prefs?.preferred_mode || 'walking')
  const [history, setHistory] = useState({ status: 'loading', items: [] })
  const [weather, setWeather] = useState(null)
  const [reports, setReports] = useState([])

  useEffect(() => {
    api.get('/api/journeys').then((items) => setHistory({ status: 'ok', items })).catch((e) => setHistory({ status: 'error', items: [], error: e.message }))
    api.get('/api/reports/recent?limit=5').then(setReports).catch(() => {})
  }, [])
  useEffect(() => {
    if (!geo.position) return
    api.get(`/api/geo/weather?${qs({ lat: geo.position.lat, lon: geo.position.lon })}`).then(setWeather).catch(() => setWeather(null))
  }, [geo.position])

  const hour = new Date().getHours()
  const night = hour >= 19 || hour < 6
  const greet = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'

  const go = () => nav('/app/navigate', { state: { origin, destination: dest, mode, autorun: !!origin } })

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-muted flex items-center gap-1.5">{night ? <MoonStar className="h-4 w-4" /> : <Sun className="h-4 w-4" />}{greet}</p>
          <h1 className="text-2xl sm:text-3xl font-extrabold">{user?.full_name?.split(' ')[0]}, where are you heading?</h1>
        </div>
        <Link to="/app/emergency" className="btn-danger px-5 py-3"><Siren className="h-5 w-5" />Quick SOS</Link>
      </div>

      {journey && (
        <Card className="p-4 border-accent/60 flex flex-wrap items-center gap-4">
          <Compass className="h-8 w-8 text-accent" />
          <div className="flex-1 min-w-0"><p className="font-bold truncate">Active journey to {journey.dest_label || 'destination'}</p>
            <p className="text-sm text-muted">{live.remaining != null ? `${km(live.remaining)} remaining` : km(journey.distance_m)} · {journey.sharing_active ? 'Shared with contacts' : 'Not shared'}</p></div>
          <Link to="/app/journey" className="btn-primary">Open<ArrowRight className="h-4 w-4" /></Link>
        </Card>
      )}

      <div className="grid lg:grid-cols-[1.4fr,1fr] gap-5">
        <Card className="p-5">
          <SectionTitle icon={Navigation} title="Find Safer Routes" subtitle="Compare up to three routes by Night Activity Score." />
          <div className="space-y-3">
            <PlaceSearch icon="origin" value={origin} onChange={setOrigin} placeholder="Starting point (or use current location)" onUseLocation={geo.locate} locating={geo.status === 'locating'} />
            {geo.status === 'idle' && <button className="text-xs text-info font-semibold" onClick={geo.locate}>Use my current location (asks permission)</button>}
            {geo.error && <Alert kind="warning">{geo.error}</Alert>}
            <PlaceSearch value={dest} onChange={setDest} placeholder="Search destination" near={origin} />
            <Segmented value={mode} onChange={setMode} options={[{ value: 'walking', label: 'Walking', icon: Footprints }, { value: 'driving', label: 'Driving', icon: Car }]} />
            <button className="btn-primary w-full py-3" disabled={!dest} onClick={go}><Navigation className="h-4 w-4" />Find Safer Routes</button>
            <p className="text-xs text-muted">Need a different start point or departure time? You can change both on the next screen.</p>
          </div>
        </Card>

        <Card className="p-5">
          <SectionTitle icon={CloudSun} title="Safety overview" />
          <ul className="space-y-3 text-sm">
            <li className="flex gap-3"><MoonStar className="h-5 w-5 text-accent shrink-0" />
              <span>{night ? 'Night-time: many shops are closed. Scores account for opening hours at your departure time.' : 'Daytime: plan ahead – scores change after shops close.'}</span></li>
            <li className="flex gap-3"><CloudSun className="h-5 w-5 text-info shrink-0" />
              <span>{weather ? `${weather.condition}, ${Math.round(weather.temperature_c)}°C${weather.warnings.length ? ' – ' + weather.warnings.join('; ') : ''}` : geo.position ? 'Weather unavailable right now.' : 'Share your location to see local weather.'}</span></li>
            <li className="flex gap-3"><Users className={`h-5 w-5 shrink-0 ${contacts.length ? 'text-safe' : 'text-caution'}`} />
              <span>{cStatus === 'loading' ? 'Loading contacts…' : contacts.length ? `${contacts.length} emergency contact(s) saved.` : <>No emergency contacts. <Link className="text-accent font-semibold" to="/app/contacts">Add now</Link></>}</span></li>
            <li className="flex gap-3"><TriangleAlert className="h-5 w-5 text-caution shrink-0" />
              <span>{reports.length ? `${reports.length} recent community report(s). Latest: ${reportLabel(reports[0].category)} (${ago(reports[0].created_at)})` : 'No recent community reports.'}</span></li>
          </ul>
          <div className="grid grid-cols-2 gap-2 mt-4">
            <Link to="/app/contacts" className="btn-ghost text-xs"><Users className="h-4 w-4" />Contacts</Link>
            <Link to="/app/reports" className="btn-ghost text-xs"><TriangleAlert className="h-4 w-4" />Report issue</Link>
          </div>
        </Card>
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        <Card className="p-5">
          <SectionTitle icon={Building2} title="Nearby assistance" subtitle="From your current location" />
          {geo.position ? <SafeStops position={geo.position} limit={5} compact /> : (
            <Empty icon={Building2} title="Location needed" action={<button className="btn-primary" onClick={geo.locate}>{geo.status === 'locating' ? <Spinner className="h-4 w-4" /> : null}Use my location</button>}>
              We only access your location after you tap the button.
            </Empty>
          )}
        </Card>
        <Card className="p-5">
          <SectionTitle icon={History} title="Recent journeys" />
          {history.status === 'loading' && <Spinner className="h-5 w-5 text-accent" />}
          {history.status === 'error' && <Alert kind="error">{history.error}</Alert>}
          {history.status === 'ok' && !history.items.length && <Empty icon={Clock} title="No journeys yet">Start a journey after comparing routes.</Empty>}
          <ul className="divide-y divide-line/50">
            {history.items.slice(0, 6).map((h) => (
              <li key={h.id} className="py-2.5 flex items-center gap-3">
                {h.night_score != null && <ScoreBadge score={h.night_score} showLabel={false} />}
                <div className="min-w-0 flex-1"><p className="text-sm font-semibold truncate">{h.dest_label || 'Destination'}</p>
                  <p className="text-xs text-muted">{dateTime(h.started_at)} · {h.mode} · {km(h.distance_m)} · {mins(h.duration_s)}</p></div>
                <span className={`chip ${h.status === 'completed' ? 'bg-safe/20 text-safe' : h.status === 'active' ? 'bg-accent/20 text-accent' : 'bg-panel2 text-muted'}`}>{h.status}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  )
}
