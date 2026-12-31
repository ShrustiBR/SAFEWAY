import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CheckCircle2, Clock, Copy, ExternalLink, RefreshCw, CornerUpRight, Flag, LocateFixed, Navigation, Share2, ShieldCheck, Siren, StopCircle, XCircle, Building2 } from 'lucide-react'
import MapView from '../map/MapView'
import { Alert, Empty, Modal, ScoreBadge, Spinner, useToast } from '../components/ui'
import { useJourney } from '../hooks/useJourney'
import { useContacts } from '../contacts/ContactsManager'
import { km, localIso, mins, timeOf } from '../safety/format'
import { api } from '../services/api'

export default function Journey() {
  const j = useJourney()
  const { journey, steps, live } = j
  const nav = useNavigate()
  const toast = useToast()
  const [fitKey, setFitKey] = useState(1)
  const [trail, setTrail] = useState([])
  const [shareOpen, setShareOpen] = useState(false)
  const [confirmEnd, setConfirmEnd] = useState(null)

  useEffect(() => {
    if (live.position) setTrail((t) => [...t.slice(-300), [live.position.lon, live.position.lat]])
  }, [live.position])

  // re-check open/closed status along the active route every few minutes
  const [liveScore, setLiveScore] = useState(null)
  const [checking, setChecking] = useState(false)
  const recheck = async (silent = false) => {
    if (!journey?.route_id) return
    setChecking(true)
    try {
      const r = await api.post(`/api/routes/${journey.route_id}/rescore?departure_time=${encodeURIComponent(localIso(new Date()))}`)
      setLiveScore((prev) => {
        const base = prev?.score ?? journey.night_score
        const now = r.route.night_score
        if (!silent && base != null && now != null && base - now >= 15) toast(`Fewer places are open along your route now (score ${Math.round(base)} → ${Math.round(now)}). Consider an alternative.`, 'warning')
        return { score: now, open: r.route.open_establishments, at: new Date(), refresh: r.data_status?.refresh_min || 7 }
      })
    } catch { /* keep last value */ } finally { setChecking(false) }
  }
  useEffect(() => {
    if (!journey?.route_id) return undefined
    recheck(true)
    const t = setInterval(() => recheck(false), (liveScore?.refresh || 7) * 60000)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [journey?.route_id])

  if (!journey) {
    return (
      <div className="max-w-xl mx-auto p-6">
        <Empty icon={Navigation} title="No active journey" action={<Link to="/app/navigate" className="btn-primary">Plan a route</Link>}>
          Plan and compare routes, then press Start journey for live tracking, check-ins and sharing.
        </Empty>
      </div>
    )
  }

  const route = { id: journey.route_id, geometry: journey.geometry, night_score: journey.night_score }
  const step = steps[live.stepIndex] || steps[0]
  const copy = async () => {
    try { await navigator.clipboard.writeText(journey.share_url); toast('Tracking link copied', 'success') } catch { toast('Copy failed – select the link manually', 'warning') }
  }

  return (
    <div className="map-page flex flex-col md:flex-row">
      <div className="relative flex-1 min-h-[45%]">
        <MapView routes={[route]} selectedRouteId={route.id} destination={{ lat: journey.dest_lat, lon: journey.dest_lon }}
          userPos={live.position} trail={trail} fitKey={fitKey} />
        <button className="absolute top-3 left-3 btn-ghost !bg-panel shadow-card !px-3" onClick={() => setFitKey((k) => k + 1)} aria-label="Fit route"><LocateFixed className="h-4 w-4 text-info" /></button>
        {step && (
          <div className="absolute top-3 left-16 right-14 md:right-auto md:max-w-md card px-4 py-3 flex items-center gap-3">
            <CornerUpRight className="h-7 w-7 text-accent shrink-0" />
            <div className="min-w-0"><p className="font-bold leading-tight">{step.instruction}</p><p className="text-xs text-muted">{km(step.distance_m)} for this step</p></div>
          </div>
        )}
      </div>

      <aside className="md:w-[380px] shrink-0 bg-panel border-t md:border-t-0 md:border-l border-line/60 overflow-y-auto scrollbar-thin p-4 space-y-4 max-h-[55%] md:max-h-none">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-muted">Heading to</p>
            <h1 className="font-extrabold text-lg truncate">{journey.dest_label || 'Destination'}</h1>
            <p className="text-xs text-muted truncate">{journey.route_name}</p>
          </div>
          {journey.night_score != null && <ScoreBadge score={journey.night_score} showLabel={false} />}
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          <Metric label="Remaining" value={live.remaining != null ? km(live.remaining) : km(journey.distance_m)} />
          <Metric label="ETA" value={live.eta ? timeOf(live.eta) : mins(journey.duration_s)} />
          <Metric label="Off route" value={live.offRoute != null ? km(live.offRoute) : '–'} warn={live.offRoute > 50} />
        </div>
        <div className="rounded-xl bg-bg/50 border border-line/50 p-3 text-xs flex items-center gap-2">
          <span>Live score: <b>{liveScore?.score != null ? Math.round(liveScore.score) : journey.night_score != null ? Math.round(journey.night_score) : '–'}</b>
            {liveScore && <> · {liveScore.open} open now · checked {timeOf(liveScore.at)}</>}</span>
          <button className="ml-auto chip bg-panel2 text-muted" onClick={() => recheck(false)} disabled={checking}>{checking ? <Spinner className="h-3 w-3" /> : <RefreshCw className="h-3 w-3" />}Re-check</button>
        </div>
        <a className="btn-ghost w-full" target="_blank" rel="noreferrer" href={googleLink(journey, live.position)}><ExternalLink className="h-4 w-4 text-info" />Navigate in Google Maps</a>
        {live.error && <Alert kind="warning">{live.error}</Alert>}
        {!live.position && !live.error && <p className="text-xs text-muted flex items-center gap-2"><Spinner className="h-3.5 w-3.5" />Waiting for your GPS position…</p>}

        <div className="card p-3.5 !shadow-none bg-bg/40">
          <div className="flex items-center justify-between">
            <p className="font-semibold text-sm flex items-center gap-2"><Share2 className="h-4 w-4 text-info" />Live sharing</p>
            <span className={`chip ${journey.sharing_active ? 'bg-safe/20 text-safe' : 'bg-panel2 text-muted'}`}>{journey.sharing_active ? 'Active' : 'Off'}</span>
          </div>
          {journey.sharing_active ? (
            <div className="mt-2 space-y-2">
              <div className="flex gap-2"><input className="input !py-1.5 text-xs" readOnly value={journey.share_url || ''} onFocus={(e) => e.target.select()} />
                <button className="btn-ghost !px-2.5" onClick={copy} aria-label="Copy link"><Copy className="h-4 w-4" /></button></div>
              <button className="btn-ghost w-full text-danger" onClick={async () => { await j.stopSharing(); toast('Sharing stopped. The link no longer works.', 'success') }}><StopCircle className="h-4 w-4" />Stop sharing</button>
            </div>
          ) : <button className="btn-info w-full mt-2" onClick={() => setShareOpen(true)}><Share2 className="h-4 w-4" />Share with contacts</button>}
        </div>

        <div className="card p-3.5 !shadow-none bg-bg/40">
          <div className="flex items-center justify-between">
            <p className="font-semibold text-sm flex items-center gap-2"><Clock className="h-4 w-4 text-accent" />Safety check-ins</p>
            <select className="input !w-auto !py-1 text-xs" value={journey.checkin_interval_min} onChange={(e) => j.setCheckinInterval(Number(e.target.value))} aria-label="Check-in interval">
              {[0, 5, 10, 15, 20, 30].map((m) => <option key={m} value={m}>{m ? `Every ${m} min` : 'Off'}</option>)}
            </select>
          </div>
          {j.checkin.nextAt && journey.checkin_interval_min > 0 && <p className="text-xs text-muted mt-1.5">Next check-in around {timeOf(j.checkin.nextAt)}</p>}
          <button className="btn-ghost w-full mt-2" onClick={j.requestCheckinNow}><ShieldCheck className="h-4 w-4" />Check in now</button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Link to="/app/emergency" className="btn-danger py-3"><Siren className="h-4 w-4" />SOS</Link>
          <Link to="/app/emergency#safe-stops" className="btn-ghost py-3"><Building2 className="h-4 w-4" />Safe stops</Link>
          <button className="btn-primary py-3" onClick={() => setConfirmEnd('complete')}><CheckCircle2 className="h-4 w-4" />Arrived</button>
          <button className="btn-ghost py-3" onClick={() => setConfirmEnd('cancel')}><XCircle className="h-4 w-4" />End journey</button>
        </div>

        {steps.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer font-semibold text-muted">All directions ({steps.length})</summary>
            <ol className="mt-2 space-y-1.5">
              {steps.map((s, i) => (
                <li key={i} className={`flex gap-2 ${i === live.stepIndex ? 'text-accent font-semibold' : ''}`}>
                  {i === steps.length - 1 ? <Flag className="h-4 w-4 shrink-0 mt-0.5" /> : <span className="w-4 text-xs text-muted mt-0.5">{i + 1}</span>}
                  <span>{s.instruction} <span className="text-muted text-xs">{s.distance_m ? km(s.distance_m) : ''}</span></span>
                </li>
              ))}
            </ol>
          </details>
        )}
      </aside>

      <ShareModal open={shareOpen} onClose={() => setShareOpen(false)} onShare={async (ids) => {
        try {
          const r = await j.shareJourney(ids)
          const sim = r.delivery_mode === 'simulation'
          toast(sim ? 'Sharing on. SIMULATION: no SMS sent – copy the link and send it yourself.' : `Link sent by ${r.delivery_mode === 'whatsapp' ? 'WhatsApp' : 'SMS'} to ${r.notifications.filter((n) => n.status === 'sent').length} contact(s).`, sim ? 'warning' : 'success')
        } catch (e) { toast(e.message, 'error') }
      }} />

      <Modal open={!!confirmEnd} onClose={() => setConfirmEnd(null)} title={confirmEnd === 'complete' ? 'Confirm arrival' : 'End journey?'}>
        <p className="text-sm text-muted mb-4">{confirmEnd === 'complete' ? 'This ends tracking' + (journey.sharing_active ? ' and tells your contacts you arrived.' : '.') : 'Tracking and sharing will stop.'}</p>
        <div className="flex gap-2">
          <button className="btn-ghost flex-1" onClick={() => setConfirmEnd(null)}>Back</button>
          <button className="btn-primary flex-1" onClick={async () => {
            const kind = confirmEnd; setConfirmEnd(null)
            try {
              if (kind === 'complete') { await j.completeJourney(); toast('Journey completed. Glad you made it.', 'success') } else { await j.cancelJourney(); toast('Journey ended', 'info') }
              nav('/app')
            } catch (e) { toast(e.message, 'error') }
          }}>Confirm</button>
        </div>
      </Modal>
    </div>
  )
}

function Metric({ label, value, warn }) {
  return <div className="rounded-xl bg-bg/50 border border-line/50 py-2.5"><p className="text-[10px] uppercase tracking-wide text-muted">{label}</p><p className={`font-extrabold ${warn ? 'text-caution' : ''}`}>{value}</p></div>
}

function ShareModal({ open, onClose, onShare }) {
  const { contacts } = useContacts()
  const [ids, setIds] = useState([])
  useEffect(() => { setIds(contacts.filter((c) => c.receive_alerts).map((c) => c.id)) }, [contacts])
  return (
    <Modal open={open} onClose={onClose} title="Share live journey">
      <p className="text-sm text-muted mb-3">Selected contacts receive a link showing your live location, route and ETA until you stop sharing or the journey ends.</p>
      {!contacts.length ? <Alert kind="warning">Add emergency contacts first (Contacts page).</Alert> : (
        <div className="space-y-1.5 mb-4">{contacts.map((c) => (
          <label key={c.id} className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-[#20C997]" checked={ids.includes(c.id)}
            onChange={(e) => setIds(e.target.checked ? [...ids, c.id] : ids.filter((x) => x !== c.id))} />{c.name}<span className="text-xs text-muted">{c.phone}</span></label>))}
        </div>
      )}
      <button className="btn-info w-full" disabled={!ids.length} onClick={() => { onShare(ids); onClose() }}><Share2 className="h-4 w-4" />I consent – share my location</button>
    </Modal>
  )
}

function googleLink(j, pos) {
  const g = j.geometry || []
  const origin = pos ? `${pos.lat},${pos.lon}` : g.length ? `${g[0][1]},${g[0][0]}` : ''
  const n = j.mode === 'driving' ? 8 : 3
  const way = g.length > 10 ? Array.from({ length: n }, (_, i) => g[Math.floor((g.length * (i + 1)) / (n + 1))]).map(([x, y]) => `${y.toFixed(6)},${x.toFixed(6)}`).join('|') : ''
  const p = new URLSearchParams({ api: '1', origin, destination: `${j.dest_lat},${j.dest_lon}`, travelmode: j.mode === 'driving' ? 'driving' : 'walking' })
  if (way && !pos) p.set('waypoints', way)
  return `https://www.google.com/maps/dir/?${p.toString()}`
}
