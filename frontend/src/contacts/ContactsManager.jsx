import { useEffect, useState } from 'react'
import { BellOff, BellRing, Pencil, Phone, Plus, Star, Trash2, UserRound, Users } from 'lucide-react'
import { api } from '../services/api'
import { Alert, Card, Empty, Field, Modal, SectionTitle, Spinner, Toggle, useToast } from '../components/ui'
import { RELATIONSHIPS, cap } from '../safety/format'

const BLANK = { name: '', relationship_type: 'mother', country: '+91', number: '', email: '', is_primary: false, receive_alerts: true }
const COUNTRY_CODES = ['+91', '+1', '+44', '+61', '+971', '+65', '+49', '+33', '+81', '+977', '+94', '+880']

function validate(f) {
  const e = {}
  if (!f.name.trim()) e.name = 'Name is required'
  const digits = f.number.replace(/[\s-]/g, '')
  if (!/^\d{6,14}$/.test(digits)) e.number = 'Enter digits only, 6–14 numbers (without the country code)'
  else if (f.country === '+91' && !/^[6-9]\d{9}$/.test(digits)) e.number = 'Indian mobile numbers have 10 digits and start with 6–9'
  if (f.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)) e.email = 'Invalid email'
  return e
}

function splitPhone(phone) {
  const cc = COUNTRY_CODES.find((c) => phone.startsWith(c)) || '+91'
  return { country: cc, number: phone.slice(cc.length) }
}

export function useContacts() {
  const [contacts, setContacts] = useState([])
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState(null)
  const load = async () => {
    try { setContacts(await api.get('/api/contacts')); setStatus('ok') } catch (e) { setError(e.message); setStatus('error') }
  }
  useEffect(() => { load() }, [])
  return { contacts, status, error, reload: load }
}

export default function ContactsManager() {
  const { contacts, status, error, reload } = useContacts()
  const [form, setForm] = useState(null)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(null)
  const toast = useToast()

  const openNew = () => { setForm({ ...BLANK, is_primary: contacts.length === 0 }); setErrors({}) }
  const openEdit = (c) => { setForm({ ...c, ...splitPhone(c.phone), email: c.email || '' }); setErrors({}) }

  const save = async (e) => {
    e.preventDefault()
    const v = validate(form)
    setErrors(v)
    if (Object.keys(v).length) return
    setSaving(true)
    const body = { name: form.name.trim(), relationship_type: form.relationship_type, phone: form.country + form.number.replace(/[\s-]/g, ''),
      email: form.email || null, is_primary: form.is_primary, receive_alerts: form.receive_alerts }
    try {
      if (form.id) await api.put(`/api/contacts/${form.id}`, body)
      else await api.post('/api/contacts', body)
      toast(form.id ? 'Contact updated' : 'Contact added', 'success')
      setForm(null); reload()
    } catch (err) { setErrors({ form: err.message }) } finally { setSaving(false) }
  }

  const act = async (fn, msg) => { try { await fn(); toast(msg, 'success'); reload() } catch (e) { toast(e.message, 'error') } }

  return (
    <Card className="p-5">
      <SectionTitle icon={Users} title="Emergency contacts" subtitle="Entered manually – SAFEWAY never reads your phone's contacts."
        action={<button className="btn-primary" onClick={openNew}><Plus className="h-4 w-4" />Add</button>} />
      {status === 'loading' && <div className="flex justify-center py-8"><Spinner className="h-6 w-6 text-accent" /></div>}
      {status === 'error' && <Alert kind="error">{error}</Alert>}
      {status === 'ok' && !contacts.length && (
        <Empty icon={UserRound} title="No emergency contacts yet" action={<button className="btn-primary" onClick={openNew}><Plus className="h-4 w-4" />Add your first contact</button>}>
          Add a parent, sibling or trusted friend who should receive SOS alerts and journey links.
        </Empty>
      )}
      <div className="grid sm:grid-cols-2 gap-3">
        {contacts.map((c) => (
          <div key={c.id} className={`rounded-2xl border p-4 bg-bg/40 ${c.is_primary ? 'border-accent/70' : 'border-line/60'}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-bold truncate flex items-center gap-1.5">{c.name}{c.is_primary && <span className="chip bg-accent/20 text-accent"><Star className="h-3 w-3" />Primary</span>}</p>
                <p className="text-xs text-muted">{cap(c.relationship_type)}</p>
                <p className="text-sm mt-1 font-mono">{c.phone}</p>
                <p className={`text-xs mt-1 flex items-center gap-1 ${c.receive_alerts ? 'text-safe' : 'text-muted'}`}>
                  {c.receive_alerts ? <BellRing className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
                  {c.receive_alerts ? 'Receives emergency alerts' : 'Alerts off'}
                </p>
              </div>
              <a href={`tel:${c.phone}`} className="p-2.5 rounded-xl bg-safe/15 text-safe" aria-label={`Call ${c.name}`}><Phone className="h-4 w-4" /></a>
            </div>
            <div className="flex flex-wrap gap-1.5 mt-3">
              <button className="btn-ghost !px-2.5 !py-1.5 text-xs" onClick={() => openEdit(c)}><Pencil className="h-3.5 w-3.5" />Edit</button>
              {!c.is_primary && <button className="btn-ghost !px-2.5 !py-1.5 text-xs" onClick={() => act(() => api.post(`/api/contacts/${c.id}/primary`), `${c.name} is now primary`)}><Star className="h-3.5 w-3.5" />Make primary</button>}
              <button className="btn-ghost !px-2.5 !py-1.5 text-xs" onClick={() => act(() => api.put(`/api/contacts/${c.id}`, { ...c, receive_alerts: !c.receive_alerts }), 'Alert setting updated')}>
                {c.receive_alerts ? <BellOff className="h-3.5 w-3.5" /> : <BellRing className="h-3.5 w-3.5" />}{c.receive_alerts ? 'Mute alerts' : 'Enable alerts'}</button>
              <button className="btn-ghost !px-2.5 !py-1.5 text-xs text-danger" onClick={() => setConfirmDelete(c)}><Trash2 className="h-3.5 w-3.5" />Delete</button>
            </div>
          </div>
        ))}
      </div>

      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Edit contact' : 'Add emergency contact'}>
        {form && (
          <form onSubmit={save} className="space-y-3.5" noValidate>
            <Field label="Name" error={errors.name}><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={120} autoFocus /></Field>
            <Field label="Relationship">
              <select className="input" value={form.relationship_type} onChange={(e) => setForm({ ...form, relationship_type: e.target.value })}>
                {RELATIONSHIPS.map((r) => <option key={r} value={r}>{cap(r)}</option>)}
              </select>
            </Field>
            <Field label="Mobile number" error={errors.number}>
              <div className="flex gap-2">
                <select className="input !w-24" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} aria-label="Country code">
                  {COUNTRY_CODES.map((c) => <option key={c}>{c}</option>)}
                </select>
                <input className="input" inputMode="tel" placeholder="9876543210" value={form.number} onChange={(e) => setForm({ ...form, number: e.target.value })} />
              </div>
            </Field>
            <Field label="Email (optional)" error={errors.email}><input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
            <Toggle checked={form.is_primary} onChange={(v) => setForm({ ...form, is_primary: v })} label="Primary emergency contact" description="Shown first and used for quick-call" />
            <Toggle checked={form.receive_alerts} onChange={(v) => setForm({ ...form, receive_alerts: v })} label="Receive emergency alerts" description="Included by default when you trigger SOS" />
            {errors.form && <Alert kind="error">{errors.form}</Alert>}
            <button className="btn-primary w-full" disabled={saving}>{saving && <Spinner className="h-4 w-4" />}Save contact</button>
          </form>
        )}
      </Modal>
      <Modal open={!!confirmDelete} onClose={() => setConfirmDelete(null)} title="Delete contact?">
        <p className="text-sm text-muted mb-4">{confirmDelete?.name} will no longer receive alerts.</p>
        <div className="flex gap-2">
          <button className="btn-ghost flex-1" onClick={() => setConfirmDelete(null)}>Cancel</button>
          <button className="btn-danger flex-1" onClick={() => { const c = confirmDelete; setConfirmDelete(null); act(() => api.del(`/api/contacts/${c.id}`), 'Contact deleted') }}>Delete</button>
        </div>
      </Modal>
    </Card>
  )
}
