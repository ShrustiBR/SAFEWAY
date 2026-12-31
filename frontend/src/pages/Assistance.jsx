import { useEffect, useState } from 'react'
import { BadgeCheck, Building2, Clock, Crosshair, Phone, PlusCircle, ShieldCheck, XCircle } from 'lucide-react'
import MapView from '../map/MapView'
import { Alert, Card, Empty, Field, SectionTitle, Spinner, Toggle, useToast } from '../components/ui'
import { api } from '../services/api'
import { useAuth } from '../hooks/useAuth'
import { useGeolocation } from '../hooks/useGeolocation'
import { cap } from '../safety/format'

const CATS = ['hospital', 'clinic', 'pharmacy', 'fuel', 'police', 'shop', 'restaurant', 'hotel', 'other']
const SERVICES = ['Safe waiting area', 'Phone charging', 'Call for help', 'First aid', 'Drinking water', 'Washroom', 'Staff on duty 24/7']
const BLANK = { name: '', category: 'pharmacy', address: '', phone: '+91', opening_hours: 'Mo-Su 08:00-23:00', assistance_available: true, services: [] }

function PointCard({ a, children }) {
  return (
    <li className="rounded-xl border border-line/60 bg-bg/40 p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold text-sm flex items-center gap-1">{a.name}{a.status === 'verified' && <BadgeCheck className="h-4 w-4 text-accent" />}</p>
          <p className="text-xs text-muted">{cap(a.category)} · {a.address}</p>
          <p className="text-xs mt-1 flex items-center gap-1"><Clock className="h-3.5 w-3.5 text-muted" />{a.opening_hours} ·
            {a.available_now ? <span className="text-safe font-semibold">Available now</span> : a.status !== 'verified' ? <span className="text-muted">{cap(a.status)}</span> : <span className="text-caution font-semibold">Not available now</span>}</p>
          {a.services?.length > 0 && <p className="text-[11px] text-muted mt-1">{a.services.join(' · ')}</p>}
        </div>
        <a href={`tel:${a.phone}`} className="p-2 rounded-lg bg-safe/15 text-safe" aria-label={`Call ${a.name}`}><Phone className="h-4 w-4" /></a>
      </div>
      {children && <div className="flex flex-wrap gap-1.5 mt-2">{children}</div>}
    </li>
  )
}

export default function Assistance() {
  const { user } = useAuth()
  const geo = useGeolocation()
  const toast = useToast()
  const [list, setList] = useState({ status: 'loading', items: [] })
  const [mine, setMine] = useState([])
  const [queue, setQueue] = useState([])
  const [form, setForm] = useState(BLANK)
  const [point, setPoint] = useState(null)
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [fitKey, setFitKey] = useState(0)

  const load = async () => {
    try { setList({ status: 'ok', items: await api.get('/api/assistance') }) } catch (e) { setList({ status: 'error', items: [], error: e.message }) }
    api.get('/api/assistance/mine').then(setMine).catch(() => {})
    if (user?.is_admin) api.get('/api/admin/assistance?status=pending').then(setQueue).catch(() => {})
  }
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e) => {
    e.preventDefault()
    const v = {}
    if (form.name.trim().length < 2) v.name = 'Business name is required'
    if (form.address.trim().length < 3) v.address = 'Address is required'
    if (!/^\+[1-9]\d{7,14}$/.test(form.phone.replace(/[\s-]/g, ''))) v.phone = 'Use international format, e.g. +918012345678'
    if (!form.opening_hours.trim()) v.opening_hours = 'Opening hours are required'
    if (!point) v.point = 'Set the location on the map'
    setErrors(v)
    if (Object.keys(v).length) return
    setBusy(true)
    try {
      await api.post('/api/assistance', { ...form, phone: form.phone.replace(/[\s-]/g, ''), lat: point.lat, lon: point.lon })
      toast('Submitted for admin verification. It will appear to users once approved.', 'success')
      setForm(BLANK); setPoint(null); load()
    } catch (err) { setErrors({ form: err.message }) } finally { setBusy(false) }
  }
  const act = async (fn, msg) => { try { await fn(); toast(msg, 'success'); load() } catch (e) { toast(e.message, 'error') } }

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-5">
      <div><h1 className="text-2xl font-extrabold">Assistance network</h1>
        <p className="text-sm text-muted">Hospitals, pharmacies, petrol pumps and businesses that agree to help people who feel unsafe. Only admin-verified points are shown as verified.</p></div>

      <div className="grid lg:grid-cols-2 gap-5">
        <Card className="p-5">
          <SectionTitle icon={Building2} title="Verified assistance points" subtitle={`${list.items.filter((a) => a.available_now).length} available right now`} />
          {list.status === 'loading' && <Spinner className="h-5 w-5 text-accent" />}
          {list.status === 'error' && <Alert kind="error">{list.error}</Alert>}
          {list.status === 'ok' && !list.items.length && <Empty icon={Building2} title="No verified partners yet">Register a business on the right; an admin approves it.</Empty>}
          <ul className="space-y-2 max-h-[600px] overflow-auto scrollbar-thin">{list.items.map((a) => <PointCard key={a.id} a={a} />)}</ul>
        </Card>

        <Card className="p-5">
          <SectionTitle icon={PlusCircle} title="Register as an assistance point" />
          <form onSubmit={submit} className="space-y-3" noValidate>
            <Field label="Business / institution name" error={errors.name}><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Category"><select className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{CATS.map((c) => <option key={c} value={c}>{cap(c)}</option>)}</select></Field>
              <Field label="Phone" error={errors.phone}><input className="input" inputMode="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
            </div>
            <Field label="Address" error={errors.address}><input className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
            <Field label="Opening hours" error={errors.opening_hours} hint='OpenStreetMap format: "24/7", "Mo-Su 08:00-23:00", "Mo-Fr 09:00-21:00; Sa 10:00-18:00"'>
              <input className="input font-mono text-xs" value={form.opening_hours} onChange={(e) => setForm({ ...form, opening_hours: e.target.value })} /></Field>
            <div>
              <span className="label">Services offered</span>
              <div className="flex flex-wrap gap-1.5">{SERVICES.map((s) => {
                const on = form.services.includes(s)
                return <button type="button" key={s} onClick={() => setForm({ ...form, services: on ? form.services.filter((x) => x !== s) : [...form.services, s] })}
                  className={`chip normal-case tracking-normal text-xs ${on ? 'bg-accent text-[#06231a]' : 'bg-panel2 text-muted'}`}>{s}</button>
              })}</div>
            </div>
            <div>
              <span className="label">Location</span>
              <div className="h-48 rounded-xl overflow-hidden border border-line"><MapView zoom={15} destination={point} fitKey={fitKey} onClick={(p) => setPoint(p)} /></div>
              <div className="flex justify-between mt-1.5 text-xs"><span className="text-muted">{point ? `${point.lat.toFixed(5)}, ${point.lon.toFixed(5)}` : 'Tap the map'}</span>
                <button type="button" className="text-info font-semibold flex items-center gap-1" onClick={async () => { const p = await geo.locate(); if (p) { setPoint(p); setFitKey((k) => k + 1) } }}><Crosshair className="h-3.5 w-3.5" />Use my location</button></div>
              {errors.point && <p className="text-xs text-danger mt-1">{errors.point}</p>}
            </div>
            <Toggle checked={form.assistance_available} onChange={(v) => setForm({ ...form, assistance_available: v })} label="Assistance currently available" />
            {errors.form && <Alert kind="error">{errors.form}</Alert>}
            <button className="btn-primary w-full py-3" disabled={busy}>{busy && <Spinner className="h-4 w-4" />}Submit for verification</button>
          </form>
        </Card>
      </div>

      {mine.length > 0 && (
        <Card className="p-5"><SectionTitle icon={Building2} title="My registrations" />
          <ul className="grid md:grid-cols-2 gap-2">{mine.map((a) => <PointCard key={a.id} a={a}>
            <button className="btn-ghost !px-2.5 !py-1.5 text-xs" onClick={() => act(() => api.patch(`/api/assistance/${a.id}`, { assistance_available: !a.assistance_available }), 'Availability updated')}>
              {a.assistance_available ? 'Pause assistance' : 'Resume assistance'}</button>
            {a.review_note && <span className="text-xs text-muted">Admin note: {a.review_note}</span>}
          </PointCard>)}</ul></Card>
      )}

      {user?.is_admin && (
        <Card className="p-5 border-info/50">
          <SectionTitle icon={ShieldCheck} title="Pending approvals (admin)" subtitle="Check the business exists and has agreed before approving." />
          {!queue.length ? <Empty title="Nothing pending" /> : <ul className="grid md:grid-cols-2 gap-2">{queue.map((a) => <PointCard key={a.id} a={a}>
            <button className="btn-ghost !px-2.5 !py-1.5 text-xs text-safe" onClick={() => act(() => api.post(`/api/admin/assistance/${a.id}`, { approve: true }), 'Approved')}><ShieldCheck className="h-3.5 w-3.5" />Approve</button>
            <button className="btn-ghost !px-2.5 !py-1.5 text-xs text-danger" onClick={() => act(() => api.post(`/api/admin/assistance/${a.id}`, { approve: false, note: 'Could not verify' }), 'Rejected')}><XCircle className="h-3.5 w-3.5" />Reject</button>
          </PointCard>)}</ul>}
        </Card>
      )}
    </div>
  )
}
