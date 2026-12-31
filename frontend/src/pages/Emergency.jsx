import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { BadgeCheck, Building2, CircleSlash, FlaskConical, MapPin, MessageSquare, Mic, Phone, PhoneCall, Send, Users, XCircle } from 'lucide-react'
import SOSButton from '../emergency/SOSButton'
import SafeStops from '../emergency/SafeStops'
import AudioRecorder from '../audio/AudioRecorder'
import { Alert, Card, Empty, SectionTitle, Spinner, useToast } from '../components/ui'
import { useContacts } from '../contacts/ContactsManager'
import { useJourney } from '../hooks/useJourney'
import { useGeolocation } from '../hooks/useGeolocation'
import { api } from '../services/api'
import { cap, dateTime } from '../safety/format'

const smsHref = (phone, body) => `sms:${phone}${/iPhone|iPad/.test(navigator.userAgent) ? '&' : '?'}body=${encodeURIComponent(body)}`
const waHref = (phone, body) => `https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(body)}`

export default function Emergency() {
  const { contacts, status: cStatus } = useContacts()
  const { triggerSOS, lastIncident, setLastIncident, live } = useJourney()
  const geo = useGeolocation()
  const toast = useToast()
  const [info, setInfo] = useState(null)
  const [selected, setSelected] = useState(null)
  const [sending, setSending] = useState(false)
  const [history, setHistory] = useState([])

  useEffect(() => { api.get('/api/emergency/status').then(setInfo).catch(() => {}) }, [])
  useEffect(() => { if (cStatus === 'ok' && selected === null) setSelected(contacts.filter((c) => c.receive_alerts).map((c) => c.id)) }, [cStatus, contacts, selected])
  useEffect(() => { if (!live.position) geo.locate() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { api.get('/api/emergency/incidents').then(setHistory).catch(() => {}) }, [lastIncident])
  useEffect(() => { if (location.hash === '#safe-stops') document.getElementById('safe-stops')?.scrollIntoView({ behavior: 'smooth' }) }, [])

  const position = live.position || geo.position
  const primary = contacts.find((c) => c.is_primary) || contacts[0]
  const simulation = info?.delivery_mode === 'simulation'

  const activate = async () => {
    setSending(true)
    try {
      const r = await triggerSOS({ contactIds: selected, position })
      toast(r.delivery_mode !== 'simulation' ? `Emergency alert submitted to Twilio (${r.delivery_mode === 'whatsapp' ? 'WhatsApp' : 'SMS'}).` : 'SIMULATION: alert prepared but NOT sent. Use the buttons below to send it yourself.', r.delivery_mode !== 'simulation' ? 'warning' : 'info')
    } catch (e) { toast(`SOS failed: ${e.message}. Call 112 or your contacts directly.`, 'error') } finally { setSending(false) }
  }
  const cancel = async () => {
    try { await api.post(`/api/emergency/${lastIncident.incident_id}/cancel`); toast('Alert cancelled. Contacts were told you are OK' + (simulation ? ' (simulated).' : '.'), 'success'); setLastIncident(null) } catch (e) { toast(e.message, 'error') }
  }

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-extrabold">Emergency assistance</h1><p className="text-sm text-muted">Hold SOS to alert your selected contacts with your location.</p></div>
        <a href="tel:112" className="btn-danger px-5 py-3"><PhoneCall className="h-5 w-5" />Call 112</a>
      </div>

      {info && (simulation ? (
        <Alert kind="warning" title="Simulation mode – no SMS provider configured">
          Pressing SOS records the incident and prepares the message, but nothing is sent automatically. Use “Send via SMS / WhatsApp” to send it from your own phone, or call directly.
        </Alert>
      ) : info.delivery_mode === 'whatsapp' ? (
        <Alert kind="info" title="Live WhatsApp alerts (Twilio Sandbox)">
          SOS sends real WhatsApp messages. Each contact must first send the sandbox join code (shown in your Twilio console → Messaging → Try it out → WhatsApp)
          to <b>{info.whatsapp_sandbox_number}</b> once, otherwise Twilio rejects the message and it shows as “Failed” below.
        </Alert>
      ) : <Alert kind="info" title="Live SMS alerts enabled">SOS sends real SMS messages to the selected contacts via the configured provider.</Alert>)}

      <div className="grid lg:grid-cols-[1.1fr,1fr] gap-5">
        <Card className="p-6 flex flex-col items-center">
          {lastIncident ? (
            <div className="w-full space-y-4">
              <div className="flex items-center gap-3">
                <span className="grid place-items-center h-12 w-12 rounded-full bg-danger text-white animate-pulse"><Send className="h-5 w-5" /></span>
                <div><p className="font-extrabold text-danger">Emergency incident #{lastIncident.incident_id}</p>
                  <p className="text-xs text-muted">{lastIncident.delivery_mode !== 'simulation' ? `Sent through Twilio ${lastIncident.delivery_mode === 'whatsapp' ? 'WhatsApp sandbox' : 'SMS'} – see status per contact` : 'SIMULATION – no message left the server'}</p></div>
              </div>
              <div className="rounded-xl bg-bg/60 border border-line/60 p-3 text-sm">{lastIncident.message}</div>
              {lastIncident.warning && <Alert kind="warning">{lastIncident.warning}</Alert>}
              <ul className="space-y-2">
                {lastIncident.contacts_for_manual_send.map((c) => {
                  const n = lastIncident.notifications.find((x) => x.contact_id === c.id)
                  return (
                    <li key={c.id} className="rounded-xl border border-line/60 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <div><p className="font-semibold text-sm">{c.name}</p><p className="text-xs text-muted">{c.phone}</p></div>
                        <span className={`chip ${n?.status === 'sent' ? 'bg-safe/20 text-safe' : n?.status === 'failed' ? 'bg-danger/20 text-danger' : 'bg-moderate/20 text-moderate'}`}>
                          {n?.status === 'sent' ? <><BadgeCheck className="h-3 w-3" />Accepted by Twilio</> : n?.status === 'failed' ? <><CircleSlash className="h-3 w-3" />Failed</> : <><FlaskConical className="h-3 w-3" />Simulated – not sent</>}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        <a className="btn-ghost !px-2.5 !py-1.5 text-xs" href={smsHref(c.phone, lastIncident.message)}><MessageSquare className="h-3.5 w-3.5" />Send via SMS</a>
                        <a className="btn-ghost !px-2.5 !py-1.5 text-xs" href={waHref(c.phone, lastIncident.message)} target="_blank" rel="noreferrer"><Send className="h-3.5 w-3.5" />WhatsApp</a>
                        <a className="btn-ghost !px-2.5 !py-1.5 text-xs text-safe" href={`tel:${c.phone}`}><Phone className="h-3.5 w-3.5" />Call</a>
                      </div>
                    </li>
                  )
                })}
              </ul>
              {lastIncident.location_link && <a href={lastIncident.location_link} target="_blank" rel="noreferrer" className="text-xs text-info flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />View shared location</a>}
              <button className="btn-ghost w-full" onClick={cancel}><XCircle className="h-4 w-4" />I'm safe – cancel alert</button>
            </div>
          ) : (
            <>
              {sending ? <div className="h-60 grid place-items-center"><Spinner className="h-10 w-10 text-danger" /></div> : <SOSButton onActivate={activate} />}
              <div className="w-full mt-6">
                <p className="label flex items-center gap-1.5"><Users className="h-3.5 w-3.5" />Alert these contacts</p>
                {cStatus === 'loading' ? <Spinner /> : !contacts.length ? (
                  <Alert kind="warning">No emergency contacts yet. <Link to="/app/contacts" className="underline font-semibold">Add contacts</Link> so alerts reach someone.</Alert>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {contacts.map((c) => {
                      const on = selected?.includes(c.id)
                      return <button key={c.id} onClick={() => setSelected(on ? selected.filter((x) => x !== c.id) : [...(selected || []), c.id])}
                        className={`chip normal-case tracking-normal text-xs ${on ? 'bg-danger text-white' : 'bg-panel2 text-muted'}`} aria-pressed={on}>{c.name} · {cap(c.relationship_type)}</button>
                    })}
                  </div>
                )}
                <p className="text-xs text-muted mt-3 flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" />
                  {position ? `Location ready (±${Math.round(position.accuracy || 0)} m)` : geo.status === 'locating' ? 'Getting your location…' : geo.error || 'Location unavailable – the alert will be sent without it.'}</p>
              </div>
            </>
          )}
        </Card>

        <div className="space-y-5">
          <Card className="p-5">
            <SectionTitle icon={PhoneCall} title="Emergency call shortcuts" subtitle="Calls go through your phone, not the app." />
            <div className="grid grid-cols-2 gap-2">
              {[['112', 'All emergencies'], ['100', 'Police'], ['1091', 'Women helpline'], ['108', 'Ambulance']].map(([n, l]) => (
                <a key={n} href={`tel:${n}`} className="rounded-xl border border-line/60 bg-bg/40 p-3 hover:border-danger/60">
                  <p className="text-xl font-black text-danger">{n}</p><p className="text-xs text-muted">{l}</p></a>
              ))}
            </div>
            {primary && <a href={`tel:${primary.phone}`} className="btn-ghost w-full mt-3"><Phone className="h-4 w-4 text-safe" />Call {primary.name} ({cap(primary.relationship_type)})</a>}
          </Card>
          <Card className="p-5">
            <SectionTitle icon={Mic} title="Audio recording" subtitle="Only starts when you press it." />
            <AudioRecorder incidentId={lastIncident?.incident_id} />
          </Card>
        </div>
      </div>

      <Card className="p-5" id="safe-stops">
        <SectionTitle icon={Building2} title="Safe Stop Finder" subtitle="Verified partners first, then hospitals, police, pharmacies and petrol stations from OpenStreetMap." />
        <SafeStops position={position} limit={15} />
      </Card>

      <Card className="p-5">
        <SectionTitle icon={FlaskConical} title="Incident history" />
        {!history.length ? <Empty title="No incidents">Alerts you trigger appear here with their delivery mode.</Empty> : (
          <ul className="divide-y divide-line/50">
            {history.map((h) => (
              <li key={h.id} className="py-2.5 flex items-center justify-between text-sm gap-3">
                <span>#{h.id} · {cap(h.trigger)} · {dateTime(h.created_at)}</span>
                <span className="flex gap-1.5"><span className={`chip ${h.delivery_mode !== 'simulation' ? 'bg-info/20 text-info' : 'bg-moderate/20 text-moderate'}`}>{h.delivery_mode === 'simulation' ? 'Simulated' : h.delivery_mode === 'whatsapp' ? 'WhatsApp' : 'SMS'}</span>
                  <span className="chip bg-panel2 text-muted">{h.status}</span></span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
