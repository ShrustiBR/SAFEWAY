import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowDownUp, Car, ChevronUp, RefreshCw, Store as StoreIcon, Footprints, Layers, LocateFixed, MapPin, MousePointerClick, Play, RouteIcon, Search, Share2, CloudRain, Clock,
} from 'lucide-react'
import MapView from '../map/MapView'
import PlaceSearch from '../navigation/PlaceSearch'
import RouteCard from '../navigation/RouteCard'
import { Alert, Field, Modal, Segmented, Spinner, Toggle, useToast } from '../components/ui'
import { api, qs } from '../services/api'
import { useGeolocation } from '../hooks/useGeolocation'
import { useJourney } from '../hooks/useJourney'
import { useAuth } from '../hooks/useAuth'
import { useContacts } from '../contacts/ContactsManager'
import { ago, localIso, timeOf } from '../safety/format'

const LAYERS = [
  ['shops', 'Open shops'], ['hospitals', 'Hospitals'], ['police', 'Police'], ['pharmacies', 'Pharmacies'], ['fuel', 'Petrol'],
  ['transit', 'Transit'], ['cctv', 'CCTV'], ['lamps', 'Streetlights'], ['reports', 'Reports'], ['assistance', 'Partners'],
]
const toLocalInput = (d) => localIso(d).slice(0, 16)

export default function Navigate() {
  const { prefs } = useAuth()
  const j = useJourney()
  const { plan, setPlan, selectedRouteId, setSelectedRouteId, rerouteRequest, setRerouteRequest } = j
  const geo = useGeolocation()
  const loc = useLocation()
  const nav = useNavigate()
  const toast = useToast()

  const [origin, setOrigin] = useState(plan?.origin ? { ...plan.origin } : null)
  const [dest, setDest] = useState(plan?.destination ? { ...plan.destination } : null)
  const [mode, setMode] = useState(plan?.mode || prefs?.preferred_mode || 'walking')
  const [leaveNow, setLeaveNow] = useState(true)
  const [departure, setDeparture] = useState(toLocalInput(new Date()))
  const [status, setStatus] = useState('idle')
  const [error, setError] = useState(null)
  const [pick, setPick] = useState(null)
  const [layers, setLayers] = useState({ shops: true, hospitals: true, police: true, pharmacies: true, fuel: true, transit: false, cctv: true, lamps: true, reports: true, assistance: true, openOnly: true })
  const [showLayers, setShowLayers] = useState(false)
  const [heat, setHeat] = useState(false)
  const [sheetOpen, setSheetOpen] = useState(true)
  const [fitKey, setFitKey] = useState(plan ? 1 : 0)
  const [startOpen, setStartOpen] = useState(false)

  const run = async (o = origin, d = dest, m = mode) => {
    if (!o || !d) { setError('Choose both a starting point and a destination.'); return }
    setStatus('loading'); setError(null)
    try {
      const when = leaveNow ? new Date() : new Date(departure)
      const r = await api.post('/api/routes/plan', { origin: o, destination: d, mode: m, departure_time: localIso(when) })
      setPlan({ ...r, leave_now: leaveNow }); setSelectedRouteId(r.recommended_id); setFitKey((k) => k + 1); setStatus('ok'); setSheetOpen(true)
    } catch (e) { setError(e.message); setStatus('error') }
  }

  // prefill from dashboard / reroute request
  useEffect(() => {
    const s = loc.state
    if (s?.destination) {
      setOrigin(s.origin || null); setDest(s.destination); if (s.mode) setMode(s.mode)
      if (s.origin && s.autorun) run(s.origin, s.destination, s.mode || mode)
      nav('.', { replace: true, state: null })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (!rerouteRequest) return
    const { origin: o, destination: d, mode: m } = rerouteRequest
    setRerouteRequest(null)
    setDest(d); setMode(m)
    if (o) { setOrigin(o); run(o, d, m) } else useMyLocation().then((p) => p && run(p, d, m))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rerouteRequest])

  const useMyLocation = async () => {
    const p = await geo.locate()
    if (p) { setOrigin(p); setFitKey((k) => k + 1) }
    return p
  }

  const onMapClick = async ({ lat, lon }) => {
    if (!pick) return
    let label = `${lat.toFixed(5)}, ${lon.toFixed(5)}`
    try { label = (await api.get(`/api/geo/reverse?${qs({ lat, lon })}`)).label || label } catch { /* coordinates */ }
    const place = { lat, lon, label }
    if (pick === 'origin') setOrigin(place); else setDest(place)
    setPick(null)
  }

  const routes = plan?.routes || []
  const fastest = useMemo(() => Math.min(...routes.map((r) => r.duration_s)), [routes])
  const selected = routes.find((r) => r.id === selectedRouteId)

  // ---- live open/closed re-check every N minutes (Google Places cache expires on the server) ----
  const refreshMin = plan?.data_status?.refresh_min || 7
  const planRef = useRef(plan)
  planRef.current = plan
  const [rescoring, setRescoring] = useState(false)
  const rescoreAll = async () => {
    const p = planRef.current
    if (!p || rescoring) return
    setRescoring(true)
    try {
      const at = p.leave_now ? localIso(new Date()) : p.departure_time
      const res = await Promise.all(p.routes.map((r) => api.post(`/api/routes/${r.id}/rescore?${qs({ departure_time: at })}`)))
      const routesNew = p.routes.map((r, i) => ({ ...r, ...res[i].route, name: r.name, tags: r.tags.filter((t) => t !== 'Highest Night Score'), google_maps_url: r.google_maps_url }))
      const best = routesNew.reduce((a, b) => ((b.night_score ?? -1) > (a.night_score ?? -1) ? b : a))
      if (best.night_score != null) best.tags = [...best.tags, 'Highest Night Score']
      const merge = (k) => Object.values(Object.fromEntries(res.flatMap((x) => x.pois[k] || []).map((x) => [x.id, x])))
      const pois = { venues: merge('venues'), assistance: merge('assistance'), transit: merge('transit'), cameras: merge('cameras'), lamps: merge('lamps'), reports: merge('reports') }
      setPlan({ ...p, routes: routesNew, pois, data_status: { ...p.data_status, ...res[0].data_status }, rescored_at: new Date().toISOString() })
    } catch (e) { toast(`Could not refresh open/closed status: ${e.message}`, 'warning') } finally { setRescoring(false) }
  }
  useEffect(() => {
    if (!plan?.request_id) return undefined
    const t = setInterval(rescoreAll, refreshMin * 60000)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan?.request_id, refreshMin])
  const ds = plan?.data_status
  const openCount = (plan?.pois?.venues || []).filter((v) => v.open_now === true).length

  const planner = (
    <div className="space-y-3">
      <PlaceSearch icon="origin" value={origin} onChange={setOrigin} placeholder="Starting point" near={origin || dest}
        onUseLocation={useMyLocation} locating={geo.status === 'locating'} />
      <div className="flex items-center gap-2">
        <div className="flex-1"><PlaceSearch value={dest} onChange={setDest} placeholder="Where to?" near={origin} /></div>
        <button className="p-2.5 rounded-xl bg-panel2 hover:bg-line/60" aria-label="Swap start and destination" onClick={() => { setOrigin(dest); setDest(origin) }}><ArrowDownUp className="h-4 w-4" /></button>
      </div>
      {geo.error && <Alert kind="warning">{geo.error}</Alert>}
      <div className="flex gap-2 text-xs">
        <button className={`chip ${pick === 'origin' ? 'bg-accent text-[#06231a]' : 'bg-panel2 text-muted'}`} onClick={() => setPick(pick === 'origin' ? null : 'origin')}><MousePointerClick className="h-3 w-3" />Pick start on map</button>
        <button className={`chip ${pick === 'dest' ? 'bg-accent text-[#06231a]' : 'bg-panel2 text-muted'}`} onClick={() => setPick(pick === 'dest' ? null : 'dest')}><MapPin className="h-3 w-3" />Pick destination</button>
      </div>
      <Segmented value={mode} onChange={setMode} options={[{ value: 'walking', label: 'Walking', icon: Footprints }, { value: 'driving', label: 'Driving', icon: Car }]} />
      <div className="flex items-center gap-2">
        <Clock className="h-4 w-4 text-muted shrink-0" />
        <select className="input !py-2" value={leaveNow ? 'now' : 'later'} onChange={(e) => setLeaveNow(e.target.value === 'now')} aria-label="Departure">
          <option value="now">Leave now</option><option value="later">Depart at…</option>
        </select>
        {!leaveNow && <input type="datetime-local" className="input !py-2" value={departure} onChange={(e) => setDeparture(e.target.value)} aria-label="Departure time" />}
      </div>
      <button className="btn-primary w-full py-3" onClick={() => run()} disabled={status === 'loading'}>
        {status === 'loading' ? <><Spinner className="h-4 w-4" />Analysing routes…</> : <><Search className="h-4 w-4" />Find Safer Routes</>}
      </button>
      {status === 'loading' && <p className="text-xs text-muted text-center">Fetching routes, then scoring each segment against OpenStreetMap data. This can take 10–30 s.</p>}
      {error && <Alert kind="error">{error}</Alert>}
    </div>
  )

  const results = plan && (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-bold">{routes.length} route{routes.length === 1 ? '' : 's'} compared</h2>
        <span className="text-[11px] text-muted">{plan.mode} · {new Date(plan.departure_time).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</span>
      </div>
      <div className="rounded-xl bg-bg/50 border border-line/50 p-3 text-xs space-y-1.5">
        <div className="flex items-center gap-2">
          <StoreIcon className="h-4 w-4 text-safe" />
          <span><b>{openCount}</b> places open now along these routes{ds?.open_status_checked_at ? ` · checked ${timeOf(ds.open_status_checked_at)}` : ''}</span>
          <button className="ml-auto chip bg-panel2 text-muted" onClick={rescoreAll} disabled={rescoring} aria-label="Re-check open status now">
            {rescoring ? <Spinner className="h-3 w-3" /> : <RefreshCw className="h-3 w-3" />}Re-check
          </button>
        </div>
        <p className="text-muted">Open/closed status and scores refresh automatically every {refreshMin} min. Sources: {ds?.sources?.length ? ds.sources.join(' + ') : 'none'}.</p>
        {ds?.google && !ds.google.google && ds.google.reason && <p className="text-caution">Google Places not used: {ds.google.reason}</p>}
        {ds?.google?.warning && <p className="text-caution">Some Google requests failed: {ds.google.warning}</p>}
      </div>
      {plan.data_status?.source !== 'live' && (
        <Alert kind="warning" title={plan.data_status?.source === 'cache' ? 'Using cached map data' : 'Environmental data unavailable'}>
          {plan.data_status?.source === 'cache' ? `Overpass was unreachable; data from ${ago(plan.data_status.fetched_at)}.` : 'Scores rely on very limited data; confidence is Low.'}
        </Alert>
      )}
      {plan.weather && (
        <div className="flex items-center gap-2 text-xs text-muted"><CloudRain className="h-4 w-4" />{plan.weather.condition}, {Math.round(plan.weather.temperature_c)}°C
          {plan.weather.warnings.length > 0 && <span className="text-caution font-semibold">· {plan.weather.warnings[0]}</span>}</div>
      )}
      {routes.length < 3 && <p className="text-xs text-muted">The routing provider returned {routes.length} distinct route(s) for this trip.</p>}
      {routes.map((r) => <RouteCard key={r.id} route={r} selected={r.id === selectedRouteId} onSelect={setSelectedRouteId} fastestDuration={fastest} />)}
      <p className="text-[11px] text-muted">{plan.disclaimer} Data: © OpenStreetMap contributors{plan.data_status?.fetched_at ? `, fetched ${ago(plan.data_status.fetched_at)}` : ''}.</p>
      {selected && (
        <div className="sticky bottom-0 pt-2 bg-gradient-to-t from-panel via-panel to-transparent">
          <button className="btn-primary w-full py-3.5 text-base" onClick={() => setStartOpen(true)} disabled={!!j.journey}>
            <Play className="h-5 w-5" />{j.journey ? 'A journey is already active' : `Start journey · ${selected.name.split('·')[0].trim()}`}
          </button>
        </div>
      )}
    </div>
  )

  return (
    <div className="map-page flex">
      <aside className="hidden md:flex w-[400px] shrink-0 flex-col border-r border-line/60 bg-panel overflow-y-auto scrollbar-thin p-4 gap-5">
        <h1 className="text-lg font-extrabold flex items-center gap-2"><RouteIcon className="h-5 w-5 text-accent" />Find Safer Routes</h1>
        {planner}
        {results}
      </aside>

      <div className="relative flex-1">
        <MapView routes={routes} selectedRouteId={selectedRouteId} onSelectRoute={setSelectedRouteId} origin={origin} destination={dest}
          pois={plan?.pois} layers={layers} heatmap={heat} fitKey={fitKey} onClick={onMapClick}
          center={origin ? [origin.lon, origin.lat] : undefined} />
        {pick && <div className="absolute top-3 left-1/2 -translate-x-1/2 chip bg-accent text-[#06231a] shadow-card">Tap the map to set the {pick === 'origin' ? 'start' : 'destination'}</div>}

        <div className="absolute top-3 left-3 flex flex-col gap-2 z-10">
          <button className="btn-ghost !bg-panel shadow-card !px-3" onClick={() => setShowLayers((s) => !s)} aria-expanded={showLayers}><Layers className="h-4 w-4" /><span className="hidden sm:inline">Layers</span></button>
          <button className="btn-ghost !bg-panel shadow-card !px-3" onClick={useMyLocation} aria-label="Use my current location"><LocateFixed className="h-4 w-4 text-info" /></button>
          {showLayers && (
            <div className="card p-3 w-52 animate-rise">
              {LAYERS.map(([k, label]) => (
                <label key={k} className="flex items-center gap-2 py-1 text-sm"><input type="checkbox" className="accent-[#20C997]" checked={layers[k]} onChange={(e) => setLayers({ ...layers, [k]: e.target.checked })} />{label}</label>
              ))}
              <hr className="border-line/60 my-2" />
              <label className="flex items-center gap-2 py-1 text-sm"><input type="checkbox" className="accent-[#20C997]" checked={layers.openOnly} onChange={(e) => setLayers({ ...layers, openOnly: e.target.checked })} />Only open venues</label>
              <label className="flex items-center gap-2 py-1 text-sm"><input type="checkbox" className="accent-[#20C997]" checked={heat} onChange={(e) => setHeat(e.target.checked)} />Activity heatmap</label>
            </div>
          )}
        </div>
        {plan && <Legend />}

        {/* mobile bottom sheet */}
        <div className={`md:hidden absolute inset-x-0 bottom-0 z-20 card rounded-b-none transition-all ${sheetOpen ? 'max-h-[72%]' : 'max-h-[64px]'} flex flex-col`}>
          <button className="flex items-center justify-center gap-2 py-2.5 text-xs font-semibold text-muted" onClick={() => setSheetOpen((o) => !o)}>
            <span className="h-1 w-10 rounded-full bg-line" /><ChevronUp className={`h-4 w-4 transition ${sheetOpen ? 'rotate-180' : ''}`} />{sheetOpen ? 'Hide' : plan ? 'Show routes' : 'Plan a route'}
          </button>
          <div className="overflow-y-auto scrollbar-thin px-4 pb-4 space-y-5">{planner}{results}</div>
        </div>
      </div>

      <StartJourneyModal open={startOpen} onClose={() => setStartOpen(false)} route={selected}
        onStart={async (opts) => {
          try { await j.startJourney(selected.id, opts); toast('Journey started. Live tracking is on.', 'success'); nav('/app/journey') } catch (e) { toast(e.message, 'error') }
        }} />
    </div>
  )
}

function Legend() {
  return (
    <div className="absolute bottom-24 md:bottom-4 right-3 card px-3 py-2 text-[11px] space-y-1 z-10 hidden sm:block">
      {[['#00C853', 'Strong (70+)'], ['#FFD600', 'Moderate (50–69)'], ['#FF9100', 'Caution (30–49)'], ['#FF1744', 'Low (<30)']].map(([c, l]) => (
        <div key={l} className="flex items-center gap-2"><span className="h-1.5 w-6 rounded-full" style={{ background: c }} />{l}</div>
      ))}
      <div className="flex items-center gap-2"><span className="h-0 w-6 border-t-2 border-dashed border-danger" />Dark gap</div>
    </div>
  )
}

function StartJourneyModal({ open, onClose, route, onStart }) {
  const { prefs } = useAuth()
  const { contacts } = useContacts()
  const [interval, setInterval_] = useState(prefs?.checkin_interval_min ?? 10)
  const [share, setShare] = useState(prefs?.auto_share_on_journey ?? false)
  const [ids, setIds] = useState([])
  const [busy, setBusy] = useState(false)
  useEffect(() => { setIds(contacts.filter((c) => c.receive_alerts).map((c) => c.id)) }, [contacts])
  if (!route) return null
  return (
    <Modal open={open} onClose={onClose} title="Start journey">
      <div className="space-y-4">
        <p className="text-sm text-muted">{route.name} · score {Math.round(route.night_score)} · live location is used while the journey is active.</p>
        <Field label="Safety check-in every">
          <select className="input" value={interval} onChange={(e) => setInterval_(Number(e.target.value))}>
            {[0, 5, 10, 15, 20, 30].map((m) => <option key={m} value={m}>{m ? `${m} minutes` : 'Off'}</option>)}
          </select>
        </Field>
        <Toggle checked={share} onChange={setShare} label="Share live journey with contacts" description="They get a tracking link. You can stop sharing anytime." />
        {share && (contacts.length ? (
          <div className="space-y-1.5 max-h-40 overflow-auto scrollbar-thin">
            {contacts.map((c) => (
              <label key={c.id} className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-[#20C997]" checked={ids.includes(c.id)}
                onChange={(e) => setIds(e.target.checked ? [...ids, c.id] : ids.filter((x) => x !== c.id))} />{c.name} <span className="text-muted text-xs">({c.relationship_type})</span></label>
            ))}
          </div>
        ) : <Alert kind="warning">No emergency contacts saved yet. Add them in Contacts to share.</Alert>)}
        <button className="btn-primary w-full py-3" disabled={busy || (share && !ids.length && contacts.length > 0)}
          onClick={async () => { setBusy(true); await onStart({ checkinInterval: interval, share, contactIds: share ? ids : [] }); setBusy(false); onClose() }}>
          {busy ? <Spinner className="h-4 w-4" /> : share ? <Share2 className="h-4 w-4" /> : <Play className="h-4 w-4" />}Start{share ? ' & share' : ''}
        </button>
      </div>
    </Modal>
  )
}
