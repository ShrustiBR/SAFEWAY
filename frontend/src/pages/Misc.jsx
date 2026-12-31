import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { Bot, Clock, Compass, Download, KeyRound, Mic, Moon, Navigation, Shield, Sun, Trash2, User, Bell, Lock, MapPin } from 'lucide-react'
import AssistantChat from '../ai/AssistantChat'
import ContactsManager from '../contacts/ContactsManager'
import MapView from '../map/MapView'
import Logo from '../components/Logo'
import { Alert, Card, Empty, Field, Modal, ScoreBadge, SectionTitle, Segmented, Spinner, Toggle, useToast } from '../components/ui'
import { api } from '../services/api'
import { useAuth } from '../hooks/useAuth'
import { ago, dateTime, km, timeOf } from '../safety/format'

export function ContactsPage() {
  const [params] = useSearchParams()
  return (
    <div className="max-w-4xl mx-auto p-4 sm:p-6 space-y-4">
      <h1 className="text-2xl font-extrabold">Emergency contacts</h1>
      {params.get('welcome') && <Alert kind="success" title="Account created">Add at least one trusted contact – for example your father, mother, brother, sister or a close friend – so SOS alerts and journey links can reach someone.</Alert>}
      <ContactsManager />
      <p className="text-xs text-muted">Contacts are stored in your account on the SAFEWAY server and only used for alerts you trigger or journeys you choose to share.</p>
    </div>
  )
}

export function AssistantPage() {
  return (
    <div className="max-w-3xl mx-auto p-4 sm:p-6 h-full flex flex-col">
      <div className="flex items-center gap-3 mb-4"><span className="grid place-items-center h-10 w-10 rounded-xl bg-accent/15 text-accent"><Bot className="h-5 w-5" /></span>
        <div><h1 className="text-2xl font-extrabold">AI Safety Assistant</h1><p className="text-xs text-muted">Grounded in your planned routes and nearby facility data.</p></div></div>
      <Card className="p-4 flex-1 flex flex-col min-h-[520px]"><AssistantChat className="flex-1" /></Card>
      <p className="text-xs text-muted mt-2">Tip: plan a route and open Safe Stops first so the assistant has data to work with. <Link to="/app/navigate" className="text-accent">Plan a route</Link></p>
    </div>
  )
}

export function Settings() {
  const { user, setUser, prefs, savePrefs, theme, setTheme, logout } = useAuth()
  const toast = useToast()
  const [profile, setProfile] = useState({ full_name: user?.full_name || '', phone: user?.phone || '' })
  const [pw, setPw] = useState({ current_password: '', new_password: '' })
  const [p, setP] = useState(prefs)
  const [audio, setAudio] = useState([])
  const [history, setHistory] = useState([])
  const [perm, setPerm] = useState({ geolocation: 'unknown', microphone: 'unknown' })
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(null)

  useEffect(() => { setP(prefs) }, [prefs])
  useEffect(() => {
    api.get('/api/audio').then(setAudio).catch(() => {})
    api.get('/api/journeys').then(setHistory).catch(() => {})
    ;['geolocation', 'microphone'].forEach((name) => navigator.permissions?.query({ name }).then((r) => setPerm((s) => ({ ...s, [name]: r.state }))).catch(() => {}))
  }, [])

  const saveProfile = async (e) => {
    e.preventDefault(); setBusy('profile')
    try { setUser(await api.put('/api/auth/me', { full_name: profile.full_name, phone: profile.phone || null })); toast('Profile saved', 'success') } catch (er) { toast(er.message, 'error') } finally { setBusy(null) }
  }
  const savePreferences = async (patch) => {
    const next = { ...p, ...patch }; setP(next)
    try { await savePrefs(next) } catch (er) { toast(er.message, 'error') }
  }
  const changePw = async (e) => {
    e.preventDefault(); setBusy('pw')
    try { await api.post('/api/auth/change-password', pw); setPw({ current_password: '', new_password: '' }); toast('Password changed', 'success') } catch (er) { toast(er.message, 'error') } finally { setBusy(null) }
  }
  const play = async (a) => {
    try { const url = URL.createObjectURL(await api.blob(`/api/audio/${a.id}/file`)); setAudio((xs) => xs.map((x) => (x.id === a.id ? { ...x, url } : x))) } catch (er) { toast(er.message, 'error') }
  }
  const delAudio = async (a) => { try { await api.del(`/api/audio/${a.id}`); setAudio((xs) => xs.filter((x) => x.id !== a.id)); toast('Recording deleted', 'success') } catch (er) { toast(er.message, 'error') } }

  if (!p) return <div className="p-10 flex justify-center"><Spinner className="h-7 w-7 text-accent" /></div>
  return (
    <div className="max-w-4xl mx-auto p-4 sm:p-6 space-y-5">
      <h1 className="text-2xl font-extrabold">Profile & settings</h1>

      <Card className="p-5">
        <SectionTitle icon={User} title="Personal information" subtitle={user?.is_admin ? 'Administrator account' : user?.email} />
        <form onSubmit={saveProfile} className="grid sm:grid-cols-2 gap-3">
          <Field label="Full name"><input className="input" value={profile.full_name} onChange={(e) => setProfile({ ...profile, full_name: e.target.value })} /></Field>
          <Field label="Mobile" hint="With country code"><input className="input" value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} /></Field>
          <div className="sm:col-span-2"><button className="btn-primary" disabled={busy === 'profile'}>{busy === 'profile' && <Spinner className="h-4 w-4" />}Save profile</button></div>
        </form>
      </Card>

      <Card className="p-5">
        <SectionTitle icon={Navigation} title="Travel & route preferences" />
        <div className="space-y-4">
          <Field label="Preferred travel mode"><Segmented value={p.preferred_mode} onChange={(v) => savePreferences({ preferred_mode: v })} options={[{ value: 'walking', label: 'Walking' }, { value: 'driving', label: 'Driving' }]} /></Field>
          <Field label="Recommend routes by" hint="Balanced trades extra minutes against Night Activity Score.">
            <Segmented value={p.route_priority} onChange={(v) => savePreferences({ route_priority: v })} options={[{ value: 'safety', label: 'Highest score' }, { value: 'balanced', label: 'Balanced' }, { value: 'fastest', label: 'Fastest' }]} /></Field>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Default check-in interval"><select className="input" value={p.checkin_interval_min} onChange={(e) => savePreferences({ checkin_interval_min: Number(e.target.value) })}>
              {[0, 5, 10, 15, 20, 30].map((m) => <option key={m} value={m}>{m ? `${m} minutes` : 'Off'}</option>)}</select></Field>
            <Field label="Escalate after missed check-ins"><select className="input" value={p.checkin_missed_before_escalation} onChange={(e) => savePreferences({ checkin_missed_before_escalation: Number(e.target.value) })}>
              {[1, 2, 3, 4, 5].map((m) => <option key={m} value={m}>{m}</option>)}</select></Field>
          </div>
          <Toggle checked={p.auto_share_on_journey} onChange={(v) => savePreferences({ auto_share_on_journey: v })} label="Pre-select live sharing when starting a journey" description="You still confirm each time." />
        </div>
      </Card>

      <Card className="p-5">
        <SectionTitle icon={Bell} title="Notifications & privacy" />
        <Toggle checked={p.notify_push} onChange={(v) => savePreferences({ notify_push: v })} label="In-app alerts" description="Check-in prompts and deviation warnings (vibration where supported)." />
        <Toggle checked={p.notify_sms} onChange={(v) => savePreferences({ notify_sms: v })} label="SMS to contacts" description="Used when an SMS provider is configured on the server." />
        <Toggle checked={p.store_journey_history} onChange={(v) => savePreferences({ store_journey_history: v })} label="Keep journey location trail" description="When off, the location trail is deleted as soon as a journey ends. Trails are always deleted after the retention period." />
        <div className="mt-4 grid sm:grid-cols-2 gap-2 text-sm">
          <div className="rounded-xl bg-bg/50 p-3 flex items-center gap-2"><MapPin className="h-4 w-4 text-info" />Location permission: <b>{perm.geolocation}</b></div>
          <div className="rounded-xl bg-bg/50 p-3 flex items-center gap-2"><Mic className="h-4 w-4 text-danger" />Microphone permission: <b>{perm.microphone}</b></div>
        </div>
        <p className="text-xs text-muted mt-2">Permissions are managed by your browser (site settings). SAFEWAY asks only when you use a feature that needs them.</p>
      </Card>

      <Card className="p-5">
        <SectionTitle icon={theme === 'dark' ? Moon : Sun} title="Appearance" />
        <Segmented value={theme} onChange={setTheme} options={[{ value: 'dark', label: 'Dark', icon: Moon }, { value: 'light', label: 'Light', icon: Sun }]} />
      </Card>

      <Card className="p-5">
        <SectionTitle icon={Mic} title="Audio recordings" subtitle="Private to your account" />
        {!audio.length ? <Empty icon={Mic} title="No recordings" /> : (
          <ul className="space-y-2">{audio.map((a) => (
            <li key={a.id} className="rounded-xl border border-line/60 p-3">
              <div className="flex items-center justify-between gap-2 text-sm"><span>{a.label || 'Recording'} · {Math.round(a.duration_s)} s · {dateTime(a.created_at)}{a.incident_id ? ` · incident #${a.incident_id}` : ''}</span>
                <span className="flex gap-1.5">{!a.url && <button className="btn-ghost !px-2.5 !py-1.5 text-xs" onClick={() => play(a)}>Load</button>}
                  <button className="btn-ghost !px-2.5 !py-1.5 text-xs text-danger" onClick={() => delAudio(a)} aria-label="Delete recording"><Trash2 className="h-3.5 w-3.5" /></button></span></div>
              {a.url && <div className="flex items-center gap-2 mt-2"><audio controls src={a.url} className="w-full" /><a href={a.url} download={`safeway-recording-${a.id}`} className="p-2 rounded-lg bg-panel2" aria-label="Download"><Download className="h-4 w-4" /></a></div>}
            </li>))}</ul>
        )}
      </Card>

      <Card className="p-5">
        <SectionTitle icon={Clock} title="Journey history" />
        {!history.length ? <Empty title="No journeys yet" /> : (
          <ul className="divide-y divide-line/50">{history.map((h) => (
            <li key={h.id} className="py-2.5 flex items-center gap-3 text-sm">{h.night_score != null && <ScoreBadge score={h.night_score} showLabel={false} />}
              <span className="flex-1 min-w-0 truncate">{h.dest_label || 'Destination'} · {km(h.distance_m)} · {dateTime(h.started_at)}</span>
              <span className="chip bg-panel2 text-muted">{h.status}</span></li>))}</ul>
        )}
      </Card>

      <Card className="p-5">
        <SectionTitle icon={Lock} title="Account management" />
        <form onSubmit={changePw} className="grid sm:grid-cols-3 gap-3 items-end">
          <Field label="Current password"><input type="password" className="input" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} autoComplete="current-password" /></Field>
          <Field label="New password"><input type="password" className="input" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} autoComplete="new-password" /></Field>
          <button className="btn-ghost" disabled={busy === 'pw' || pw.new_password.length < 8}><KeyRound className="h-4 w-4" />Change password</button>
        </form>
        <div className="flex flex-wrap gap-2 mt-5">
          <button className="btn-ghost" onClick={logout}>Log out</button>
          <button className="btn-ghost text-danger" onClick={() => setConfirmDelete(true)}><Trash2 className="h-4 w-4" />Delete account & data</button>
        </div>
      </Card>

      <Modal open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Delete your account?" tone="danger">
        <p className="text-sm text-muted mb-4">This permanently deletes your profile, contacts, journeys, recordings and preferences.</p>
        <div className="flex gap-2"><button className="btn-ghost flex-1" onClick={() => setConfirmDelete(false)}>Cancel</button>
          <button className="btn-danger flex-1" onClick={async () => { try { await api.del('/api/auth/me'); logout() } catch (e) { toast(e.message, 'error') } }}>Delete forever</button></div>
      </Modal>
    </div>
  )
}

/** Public page for contacts who received a live-tracking link. */
export function Track() {
  const { token } = useParams()
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [fitKey, setFitKey] = useState(0)
  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const r = await api.get(`/api/track/${token}`)
        if (!alive) return
        setData((old) => { if (!old) setFitKey(1); return r }); setError(null)
      } catch (e) { if (alive) setError(e.message) }
    }
    load()
    const t = setInterval(load, 10000)
    return () => { alive = false; clearInterval(t) }
  }, [token])

  if (error && !data) return <div className="min-h-full grid place-items-center p-6"><div className="max-w-sm text-center"><Logo /><Alert kind="warning" className="mt-6">{error}</Alert></div></div>
  if (!data) return <div className="min-h-full grid place-items-center"><Spinner className="h-8 w-8 text-accent" /></div>
  const j = data.journey
  const pos = j.last_lat != null ? { lat: j.last_lat, lon: j.last_lon } : null
  return (
    <div className="h-full flex flex-col">
      <header className="flex items-center justify-between px-4 h-14 border-b border-line/60 bg-panel"><Logo /><span className="chip bg-safe/20 text-safe"><Compass className="h-3 w-3" />Live</span></header>
      <div className="flex-1 relative">
        <MapView routes={[{ id: 1, geometry: j.geometry, night_score: j.night_score }]} selectedRouteId={1} userPos={pos}
          destination={{ lat: j.dest_lat, lon: j.dest_lon }} trail={data.trail} fitKey={fitKey} />
        <div className="absolute bottom-4 inset-x-4 sm:right-auto sm:w-96 card p-4 space-y-2">
          <p className="font-bold">{data.traveller} is travelling to {j.dest_label || 'their destination'}</p>
          <div className="flex items-center gap-3 text-sm">{j.night_score != null && <ScoreBadge score={j.night_score} showLabel={false} />}
            <div><p>{j.remaining_m != null ? `${km(j.remaining_m)} remaining` : 'Starting…'}{j.eta ? ` · ETA ${timeOf(j.eta)}` : ''}</p>
              <p className="text-xs text-muted">Last update {ago(j.last_update)} · {j.status}</p></div></div>
          {data.location_stale && <Alert kind="warning">No location update for over 3 minutes. The phone may be offline or the app closed. Consider calling them.</Alert>}
          {error && <p className="text-xs text-caution">{error}</p>}
          <p className="text-[11px] text-muted flex items-center gap-1"><Shield className="h-3 w-3" />Shared by the traveller via SAFEWAY. Sharing ends when they stop it or arrive.</p>
        </div>
      </div>
    </div>
  )
}

export function NotFound() {
  return <div className="min-h-full grid place-items-center p-6"><Empty title="Page not found" action={<Link to="/" className="btn-primary">Go home</Link>}>The page you're looking for doesn't exist.</Empty></div>
}
