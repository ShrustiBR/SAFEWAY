import { useEffect, useState } from 'react'
import { Camera, CheckCheck, Crosshair, Image, ShieldCheck, ThumbsUp, TriangleAlert, XCircle } from 'lucide-react'
import MapView from '../map/MapView'
import { Alert, Card, Empty, Field, SectionTitle, Spinner, useToast } from '../components/ui'
import { api } from '../services/api'
import { useAuth } from '../hooks/useAuth'
import { useGeolocation } from '../hooks/useGeolocation'
import { REPORT_CATEGORIES, ago, cap, reportLabel } from '../safety/format'

const STATUS_STYLE = { pending: 'bg-moderate/20 text-moderate', verified: 'bg-danger/20 text-danger', rejected: 'bg-panel2 text-muted', resolved: 'bg-safe/20 text-safe' }

function ReportItem({ r, actions }) {
  const [photo, setPhoto] = useState(null)
  const showPhoto = async () => { try { setPhoto(URL.createObjectURL(await api.blob(`/api/reports/${r.id}/photo`))) } catch { /* ignore */ } }
  return (
    <li className="rounded-xl border border-line/60 bg-bg/40 p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0"><p className="font-semibold text-sm">{reportLabel(r.category)}</p><p className="text-sm text-muted mt-0.5 break-words">{r.description}</p>
          <p className="text-[11px] text-muted mt-1">{ago(r.created_at)} · {r.confirmations} confirmation(s) · expires {new Date(r.expires_at).toLocaleDateString()}</p></div>
        <span className={`chip ${STATUS_STYLE[r.status]}`}>{r.status}</span>
      </div>
      {r.has_photo && !photo && <button className="text-xs text-info mt-2 flex items-center gap-1" onClick={showPhoto}><Image className="h-3.5 w-3.5" />View photo</button>}
      {photo && <img src={photo} alt="Report evidence" className="mt-2 rounded-lg max-h-48" />}
      {actions && <div className="flex flex-wrap gap-1.5 mt-2">{actions}</div>}
    </li>
  )
}

export default function Reports() {
  const { user } = useAuth()
  const geo = useGeolocation()
  const toast = useToast()
  const [form, setForm] = useState({ category: 'broken_streetlight', description: '', photo: null })
  const [point, setPoint] = useState(null)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [recent, setRecent] = useState({ status: 'loading', items: [] })
  const [mine, setMine] = useState([])
  const [queue, setQueue] = useState([])
  const [fitKey, setFitKey] = useState(0)

  const load = async () => {
    try { setRecent({ status: 'ok', items: await api.get('/api/reports/recent?limit=50') }) } catch (e) { setRecent({ status: 'error', items: [], error: e.message }) }
    api.get('/api/reports/mine').then(setMine).catch(() => {})
    if (user?.is_admin) api.get('/api/admin/reports?status=pending').then(setQueue).catch(() => {})
  }
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const here = async () => { const p = await geo.locate(); if (p) { setPoint(p); setFitKey((k) => k + 1) } }

  const submit = async (e) => {
    e.preventDefault()
    const v = {}
    if (!point) v.point = 'Tap the map or use your location to set where the issue is.'
    if (form.description.trim().length < 5) v.description = 'Describe the issue (at least 5 characters)'
    if (form.photo && form.photo.size > 15 * 1024 * 1024) v.photo = 'Photo must be under 15 MB'
    setErrors(v)
    if (Object.keys(v).length) return
    setBusy(true)
    const fd = new FormData()
    fd.append('category', form.category); fd.append('description', form.description.trim())
    fd.append('lat', String(point.lat)); fd.append('lon', String(point.lon))
    if (form.photo) fd.append('photo', form.photo)
    try {
      await api.form('/api/reports', fd)
      toast('Report submitted. It shows as “pending” until moderated or confirmed by others.', 'success')
      setForm({ category: form.category, description: '', photo: null }); setPoint(null); load()
    } catch (err) { setErrors({ form: err.message }) } finally { setBusy(false) }
  }

  const act = async (fn, msg) => { try { await fn(); toast(msg, 'success'); load() } catch (e) { toast(e.message, 'error') } }
  const mapPois = { reports: recent.items }

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-5">
      <div><h1 className="text-2xl font-extrabold">Community safety reports</h1>
        <p className="text-sm text-muted">Reports lower the Night Activity Score of nearby segments. They expire automatically and are moderated.</p></div>

      <div className="grid lg:grid-cols-2 gap-5">
        <Card className="p-5">
          <SectionTitle icon={TriangleAlert} title="Submit a report" />
          <form onSubmit={submit} className="space-y-3.5" noValidate>
            <Field label="Issue type">
              <select className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {REPORT_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </Field>
            {form.category === 'harassment' && <Alert kind="info">If you are in danger now, use SOS or call 112. Reports are not monitored in real time.</Alert>}
            <Field label="Description" error={errors.description}>
              <textarea className="input min-h-[90px]" maxLength={1000} value={form.description} placeholder="What and where exactly? e.g. 3 streetlights out between the bus stop and the temple."
                onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </Field>
            <div>
              <span className="label">Location</span>
              <div className="h-56 rounded-xl overflow-hidden border border-line relative">
                <MapView zoom={15} destination={point} pois={mapPois} fitKey={fitKey} onClick={(p) => setPoint({ ...p, label: 'Selected on map' })}
                  center={point ? [point.lon, point.lat] : undefined} />
              </div>
              <div className="flex items-center justify-between mt-1.5 gap-2">
                <span className="text-xs text-muted">{point ? `${point.lat.toFixed(5)}, ${point.lon.toFixed(5)}` : 'Tap the map to drop a pin'}</span>
                <button type="button" className="text-xs text-info font-semibold flex items-center gap-1" onClick={here}>{geo.status === 'locating' ? <Spinner className="h-3.5 w-3.5" /> : <Crosshair className="h-3.5 w-3.5" />}Use my location</button>
              </div>
              {errors.point && <p className="text-xs text-danger mt-1">{errors.point}</p>}
              {geo.error && <p className="text-xs text-caution mt-1">{geo.error}</p>}
            </div>
            <Field label="Photo (optional)" error={errors.photo} hint="JPEG, PNG or WebP. Avoid photographing people's faces.">
              <label className="btn-ghost w-full cursor-pointer"><Camera className="h-4 w-4" />{form.photo ? form.photo.name : 'Add photo'}
                <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="hidden" onChange={(e) => setForm({ ...form, photo: e.target.files?.[0] || null })} /></label>
            </Field>
            {errors.form && <Alert kind="error">{errors.form}</Alert>}
            <button className="btn-primary w-full py-3" disabled={busy}>{busy && <Spinner className="h-4 w-4" />}Submit report</button>
          </form>
        </Card>

        <Card className="p-5">
          <SectionTitle icon={ThumbsUp} title="Recent reports" subtitle="Confirm issues you've also seen. 3 confirmations = community-verified." />
          {recent.status === 'loading' && <Spinner className="h-5 w-5 text-accent" />}
          {recent.status === 'error' && <Alert kind="error">{recent.error}</Alert>}
          {recent.status === 'ok' && !recent.items.length && <Empty title="No active reports">Be the first to flag a dark or isolated stretch.</Empty>}
          <ul className="space-y-2 max-h-[560px] overflow-auto scrollbar-thin">
            {recent.items.map((r) => <ReportItem key={r.id} r={r} actions={
              <button className="btn-ghost !px-2.5 !py-1.5 text-xs" onClick={() => act(() => api.post(`/api/reports/${r.id}/confirm`), 'Thanks for confirming')}><CheckCheck className="h-3.5 w-3.5" />I've seen this too</button>} />)}
          </ul>
        </Card>
      </div>

      {mine.length > 0 && (
        <Card className="p-5"><SectionTitle icon={TriangleAlert} title="My reports" />
          <ul className="grid md:grid-cols-2 gap-2">{mine.map((r) => <ReportItem key={r.id} r={r} />)}</ul></Card>
      )}

      {user?.is_admin && (
        <Card className="p-5 border-info/50">
          <SectionTitle icon={ShieldCheck} title="Moderation queue (admin)" subtitle={`${queue.length} pending`} />
          {!queue.length ? <Empty title="Queue is empty" /> : (
            <ul className="grid md:grid-cols-2 gap-2">{queue.map((r) => <ReportItem key={r.id} r={r} actions={<>
              <button className="btn-ghost !px-2.5 !py-1.5 text-xs text-safe" onClick={() => act(() => api.post(`/api/admin/reports/${r.id}`, { status: 'verified' }), 'Verified')}><ShieldCheck className="h-3.5 w-3.5" />Verify</button>
              <button className="btn-ghost !px-2.5 !py-1.5 text-xs" onClick={() => act(() => api.post(`/api/admin/reports/${r.id}`, { status: 'resolved' }), 'Marked resolved')}><CheckCheck className="h-3.5 w-3.5" />Resolved</button>
              <button className="btn-ghost !px-2.5 !py-1.5 text-xs text-danger" onClick={() => act(() => api.post(`/api/admin/reports/${r.id}`, { status: 'rejected' }), 'Rejected')}><XCircle className="h-3.5 w-3.5" />Reject</button>
            </>} />)}</ul>
          )}
          <p className="text-xs text-muted mt-3">{cap('statuses')}: pending → verified / resolved / rejected.</p>
        </Card>
      )}
    </div>
  )
}
