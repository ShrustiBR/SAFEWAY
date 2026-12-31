import { useCallback, useRef, useState } from 'react'
import { Flame, Layers, LocateFixed, ZoomIn } from 'lucide-react'
import MapView from '../map/MapView'
import { Alert, Spinner } from '../components/ui'
import { api, qs } from '../services/api'
import { useGeolocation } from '../hooks/useGeolocation'
import { useJourney } from '../hooks/useJourney'
import { CATEGORY_META, ago, localIso } from '../safety/format'

const LAYERS = [
  ['hospitals', 'Hospitals', 'hospital'], ['police', 'Police stations', 'police'], ['pharmacies', 'Pharmacies', 'pharmacy'],
  ['fuel', 'Petrol stations', 'fuel'], ['shops', 'Shops & venues', 'shop'], ['transit', 'Public transport', 'transit'],
  ['cctv', 'Mapped CCTV', 'cctv'], ['reports', 'Community reports', 'report'], ['assistance', 'Verified partners', 'assistance_point'],
]

export default function SafetyMap() {
  const geo = useGeolocation()
  const { plan, selectedRouteId } = useJourney()
  const [pois, setPois] = useState(null)
  const [status, setStatus] = useState({ state: 'idle' })
  const [layers, setLayers] = useState({ hospitals: true, police: true, pharmacies: true, fuel: true, shops: true, transit: true, cctv: true, reports: true, assistance: true, lamps: true, openOnly: false })
  const [heat, setHeat] = useState(true)
  const [panel, setPanel] = useState(true)
  const [fitKey, setFitKey] = useState(0)
  const timer = useRef(null)
  const ctrl = useRef(null)

  const load = useCallback((b) => {
    clearTimeout(timer.current)
    if (b.zoom < 14.5) { setStatus({ state: 'zoom' }); return }
    timer.current = setTimeout(async () => {
      ctrl.current?.abort(); ctrl.current = new AbortController()
      setStatus((s) => ({ ...s, state: 'loading' }))
      try {
        const r = await api.get(`/api/pois?${qs({ south: b.south, west: b.west, north: b.north, east: b.east, at: localIso() })}`, { signal: ctrl.current.signal })
        setPois(r); setStatus({ state: 'ok', meta: r.data_status })
      } catch (e) { if (e.name !== 'AbortError') setStatus({ state: 'error', error: e.message }) }
    }, 600)
  }, [])

  const locate = async () => { const p = await geo.locate(); if (p) setFitKey((k) => k + 1) }
  const routes = plan?.routes || []
  const counts = pois ? {
    hospital: pois.assistance.filter((a) => ['hospital', 'clinic'].includes(a.category)).length, police: pois.assistance.filter((a) => a.category === 'police').length,
    pharmacy: pois.assistance.filter((a) => a.category === 'pharmacy').length, fuel: pois.assistance.filter((a) => a.category === 'fuel').length,
    shop: pois.venues.length, transit: pois.transit.length, cctv: pois.cameras.length, report: pois.reports.length,
    assistance_point: pois.assistance.filter((a) => a.verified).length,
  } : {}

  return (
    <div className="map-page">
      <MapView zoom={15} routes={routes} selectedRouteId={selectedRouteId} pois={pois} layers={layers} heatmap={heat}
        userPos={geo.position} fitKey={fitKey} onMoveEnd={load} />

      <div className="absolute top-3 left-3 z-10 flex flex-col gap-2 max-w-[calc(100%-5rem)]">
        <div className="flex gap-2">
          <button className="btn-ghost !bg-panel shadow-card !px-3" onClick={() => setPanel((p) => !p)} aria-expanded={panel}><Layers className="h-4 w-4" />Layers</button>
          <button className="btn-ghost !bg-panel shadow-card !px-3" onClick={locate} aria-label="Show my location">{geo.status === 'locating' ? <Spinner className="h-4 w-4" /> : <LocateFixed className="h-4 w-4 text-info" />}</button>
        </div>
        {panel && (
          <div className="card p-3 w-64 animate-rise max-h-[60vh] overflow-auto scrollbar-thin">
            {LAYERS.map(([k, label, cat]) => (
              <label key={k} className="flex items-center gap-2.5 py-1.5 text-sm cursor-pointer">
                <input type="checkbox" className="accent-[#20C997]" checked={layers[k]} onChange={(e) => setLayers({ ...layers, [k]: e.target.checked })} />
                <span className="grid place-items-center h-5 w-5 rounded-full text-[10px] font-black text-[#0b1117]" style={{ background: CATEGORY_META[cat].color }}>{CATEGORY_META[cat].glyph}</span>
                <span className="flex-1">{label}</span><span className="text-xs text-muted">{counts[cat] ?? ''}</span>
              </label>
            ))}
            <label className="flex items-center gap-2.5 py-1.5 text-sm"><input type="checkbox" className="accent-[#20C997]" checked={layers.lamps} onChange={(e) => setLayers({ ...layers, lamps: e.target.checked })} />
              <span className="h-2.5 w-2.5 rounded-full bg-[#FFE57F] mx-1" /><span className="flex-1">Streetlights</span><span className="text-xs text-muted">{pois?.lamps?.length ?? ''}</span></label>
            <hr className="border-line/60 my-2" />
            <label className="flex items-center gap-2.5 py-1.5 text-sm"><input type="checkbox" className="accent-[#20C997]" checked={layers.openOnly} onChange={(e) => setLayers({ ...layers, openOnly: e.target.checked })} />Only venues open now</label>
            <label className="flex items-center gap-2.5 py-1.5 text-sm"><input type="checkbox" className="accent-[#20C997]" checked={heat} onChange={(e) => setHeat(e.target.checked)} /><Flame className="h-4 w-4 text-caution" />Activity heatmap</label>
            <p className="text-[10px] text-muted mt-2">Heatmap = density of open venues, lamps, open assistance points and transit stops from OSM. It shows mapped activity, not crime or safety.</p>
          </div>
        )}
      </div>

      <div className="absolute top-3 right-14 z-10 max-w-xs">
        {status.state === 'zoom' && <div className="chip bg-panel text-muted shadow-card normal-case tracking-normal text-xs"><ZoomIn className="h-3.5 w-3.5" />Zoom in to load safety layers</div>}
        {status.state === 'loading' && <div className="chip bg-panel text-muted shadow-card normal-case tracking-normal text-xs"><Spinner className="h-3.5 w-3.5" />Loading map data…</div>}
        {status.state === 'ok' && status.meta && <div className="chip bg-panel text-muted shadow-card normal-case tracking-normal text-[10px]">OSM data {status.meta.source === 'cache' ? 'cached' : 'live'} · {ago(status.meta.fetched_at)}</div>}
        {status.state === 'error' && <Alert kind="error" className="bg-panel">{status.error}</Alert>}
      </div>
      {geo.error && <div className="absolute bottom-24 lg:bottom-4 left-3 right-3 sm:right-auto sm:max-w-sm z-10"><Alert kind="warning" className="bg-panel">{geo.error}</Alert></div>}
    </div>
  )
}
