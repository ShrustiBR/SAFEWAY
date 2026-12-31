import { useEffect, useState } from 'react'
import { BadgeCheck, Navigation, Phone, RefreshCw, MapPinned } from 'lucide-react'
import { api, qs } from '../services/api'
import { Alert, Empty, Spinner } from '../components/ui'
import { CATEGORY_META, ago, cap, km, localIso } from '../safety/format'
import { useJourney } from '../hooks/useJourney'

const FILTERS = [
  { key: 'all', label: 'All' }, { key: 'hospital', label: 'Hospitals' }, { key: 'police', label: 'Police' },
  { key: 'pharmacy', label: 'Pharmacies' }, { key: 'fuel', label: 'Petrol' }, { key: 'verified', label: 'Verified partners' },
]

/** Safe Stop Finder: verified partners first, then OSM facilities, sorted by distance. */
export default function SafeStops({ position, limit = 12, compact = false }) {
  const [state, setState] = useState({ status: 'idle', items: [], error: null, meta: null })
  const [filter, setFilter] = useState('all')
  const { setNearby } = useJourney()

  const load = async () => {
    if (!position) return
    setState((s) => ({ ...s, status: 'loading', error: null }))
    try {
      const r = await api.get(`/api/pois/nearby?${qs({ lat: position.lat, lon: position.lon, radius: 2500, at: localIso() })}`)
      setState({ status: 'ok', items: r.items, error: null, meta: r.data_status })
      setNearby(r.items)
    } catch (e) { setState({ status: 'error', items: [], error: e.message, meta: null }) }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [position?.lat, position?.lon])

  if (!position) return <Empty icon={MapPinned} title="Location needed">Allow location access to find nearby assistance points.</Empty>
  if (state.status === 'loading' && !state.items.length) return <div className="flex justify-center py-10"><Spinner className="h-7 w-7 text-accent" /></div>
  if (state.status === 'error') return <Alert kind="error" title="Could not load nearby places">{state.error} <button className="underline" onClick={load}>Retry</button></Alert>

  const items = state.items.filter((i) => filter === 'all' || (filter === 'verified' ? i.verified : i.category === filter || (filter === 'hospital' && i.category === 'clinic')))
  return (
    <div className="space-y-3">
      {!compact && (
        <div className="flex gap-1.5 overflow-x-auto scrollbar-thin pb-1">
          {FILTERS.map((f) => (
            <button key={f.key} onClick={() => setFilter(f.key)}
              className={`chip whitespace-nowrap ${filter === f.key ? 'bg-accent text-[#06231a]' : 'bg-panel2 text-muted'}`}>{f.label}</button>
          ))}
          <button onClick={load} className="chip bg-panel2 text-muted ml-auto" aria-label="Refresh"><RefreshCw className="h-3 w-3" /></button>
        </div>
      )}
      {state.meta?.source === 'cache' && <Alert kind="warning">Live map data unavailable; showing cached data from {ago(state.meta.fetched_at)}.</Alert>}
      {!items.length ? <Empty title="Nothing found nearby">No matching facilities within 2.5 km in the map data.</Empty> : (
        <ul className="space-y-2">
          {items.slice(0, limit).map((p) => {
            const meta = CATEGORY_META[p.category] || { label: cap(p.category), color: '#8493A3', glyph: '•' }
            return (
              <li key={p.id} className="flex items-center gap-3 rounded-xl bg-bg/50 border border-line/50 p-3">
                <span className="grid place-items-center h-10 w-10 rounded-xl font-black text-[#0b1117] shrink-0" style={{ background: p.verified ? '#20C997' : meta.color }}>{p.verified ? '✓' : meta.glyph}</span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-sm truncate flex items-center gap-1">{p.name || `Unnamed ${meta.label.toLowerCase()}`}
                    {p.verified && <BadgeCheck className="h-4 w-4 text-accent shrink-0" aria-label="Verified" />}</p>
                  <p className="text-xs text-muted truncate">
                    {meta.label} · {km(p.distance_m)} ·{' '}
                    {p.open_now === true ? <span className="text-safe font-semibold">{p.hours_hint || 'Open now'}</span>
                      : p.open_now === false ? <span className="text-caution font-semibold">Closed now</span> : 'hours not listed'}
                    {p.verified && p.assistance_available === false && <span className="text-caution"> · assistance paused</span>}
                  </p>
                  {!p.verified && <p className="text-[10px] text-muted">OpenStreetMap listing – not verified</p>}
                </div>
                <div className="flex gap-1.5">
                  {p.phone && <a href={`tel:${p.phone}`} className="p-2 rounded-lg bg-safe/15 text-safe" aria-label={`Call ${p.name || meta.label}`}><Phone className="h-4 w-4" /></a>}
                  <a href={`https://www.openstreetmap.org/directions?engine=fossgis_osrm_foot&route=${position.lat}%2C${position.lon}%3B${p.lat}%2C${p.lon}`}
                    target="_blank" rel="noreferrer" className="p-2 rounded-lg bg-info/15 text-info" aria-label="Directions"><Navigation className="h-4 w-4" /></a>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
