import { useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Eye, EyeOff, KeyRound, LogIn, Mail, UserPlus } from 'lucide-react'
import Logo from '../components/Logo'
import { Alert, Field, Spinner } from '../components/ui'
import { useAuth } from '../hooks/useAuth'
import { api } from '../services/api'

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

function Shell({ title, subtitle, children }) {
  return (
    <div className="min-h-full grid place-items-center px-4 py-10 relative overflow-hidden">
      <div className="absolute -top-32 -right-32 h-96 w-96 rounded-full bg-accent/15 blur-3xl" />
      <div className="relative w-full max-w-md">
        <Link to="/" className="flex justify-center mb-6"><Logo /></Link>
        <div className="card p-6 sm:p-8 animate-rise">
          <h1 className="text-2xl font-extrabold">{title}</h1>
          {subtitle && <p className="text-sm text-muted mt-1 mb-6">{subtitle}</p>}
          {children}
        </div>
      </div>
    </div>
  )
}

function PasswordInput({ value, onChange, autoComplete = 'current-password' }) {
  const [show, setShow] = useState(false)
  return (
    <div className="relative">
      <input className="input pr-10" type={show ? 'text' : 'password'} value={value} onChange={onChange} autoComplete={autoComplete} />
      <button type="button" className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted p-1" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}>
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  )
}

export function Login() {
  const { login } = useAuth()
  const nav = useNavigate()
  const loc = useLocation()
  const [f, setF] = useState({ email: '', password: '' })
  const [err, setErr] = useState({})
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault()
    const v = {}
    if (!EMAIL.test(f.email)) v.email = 'Enter a valid email'
    if (!f.password) v.password = 'Enter your password'
    setErr(v)
    if (Object.keys(v).length) return
    setBusy(true)
    try { await login(f.email.trim(), f.password); nav(loc.state?.from || '/app', { replace: true }) } catch (ex) { setErr({ form: ex.message }) } finally { setBusy(false) }
  }
  return (
    <Shell title="Welcome back" subtitle="Log in to plan routes and manage your safety settings.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Email" error={err.email}><input className="input" type="email" autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} autoFocus /></Field>
        <Field label="Password" error={err.password}><PasswordInput value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
        <div className="text-right -mt-2"><Link to="/forgot-password" className="text-xs text-accent font-semibold">Forgot password?</Link></div>
        {err.form && <Alert kind="error">{err.form}</Alert>}
        <button className="btn-primary w-full py-3" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : <LogIn className="h-4 w-4" />}Log in</button>
      </form>
      <p className="text-sm text-muted text-center mt-6">New to SAFEWAY? <Link to="/register" className="text-accent font-semibold">Create an account</Link></p>
    </Shell>
  )
}

export function Register() {
  const { register } = useAuth()
  const nav = useNavigate()
  const [f, setF] = useState({ full_name: '', email: '', phone: '', password: '', confirm: '', agree: false })
  const [err, setErr] = useState({})
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault()
    const v = {}
    if (f.full_name.trim().length < 2) v.full_name = 'Enter your name'
    if (!EMAIL.test(f.email)) v.email = 'Enter a valid email'
    if (f.phone && !/^\+[1-9]\d{7,14}$/.test(f.phone.replace(/[\s-]/g, ''))) v.phone = 'Use international format, e.g. +919876543210'
    if (f.password.length < 8 || !/[A-Za-z]/.test(f.password) || !/\d/.test(f.password)) v.password = 'At least 8 characters with a letter and a number'
    if (f.password !== f.confirm) v.confirm = 'Passwords do not match'
    if (!f.agree) v.agree = 'Please accept to continue'
    setErr(v)
    if (Object.keys(v).length) return
    setBusy(true)
    try {
      await register({ full_name: f.full_name.trim(), email: f.email.trim(), phone: f.phone ? f.phone.replace(/[\s-]/g, '') : null, password: f.password })
      nav('/app/contacts?welcome=1', { replace: true })
    } catch (ex) { setErr({ form: ex.message }) } finally { setBusy(false) }
  }
  return (
    <Shell title="Create your account" subtitle="Takes 30 seconds. Next, you'll add emergency contacts.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Full name" error={err.full_name}><input className="input" autoComplete="name" value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} autoFocus /></Field>
        <Field label="Email" error={err.email}><input className="input" type="email" autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Mobile (optional)" error={err.phone} hint="With country code, e.g. +919876543210"><input className="input" inputMode="tel" autoComplete="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="Password" error={err.password}><PasswordInput autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
        <Field label="Confirm password" error={err.confirm}><PasswordInput autoComplete="new-password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} /></Field>
        <label className="flex gap-2.5 text-xs text-muted items-start">
          <input type="checkbox" className="mt-0.5 accent-[#20C997]" checked={f.agree} onChange={(e) => setF({ ...f, agree: e.target.checked })} />
          <span>I understand SAFEWAY shows estimated environmental indicators, not guarantees of safety, and that my location is only used or shared with my permission.</span>
        </label>
        {err.agree && <p className="text-xs text-danger -mt-2">{err.agree}</p>}
        {err.form && <Alert kind="error">{err.form}</Alert>}
        <button className="btn-primary w-full py-3" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}Create account</button>
      </form>
      <p className="text-sm text-muted text-center mt-6">Already registered? <Link to="/login" className="text-accent font-semibold">Log in</Link></p>
    </Shell>
  )
}

export function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [res, setRes] = useState(null)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault()
    if (!EMAIL.test(email)) { setErr('Enter a valid email'); return }
    setBusy(true); setErr(null)
    try { setRes(await api.post('/api/auth/forgot-password', { email: email.trim() })) } catch (ex) { setErr(ex.message) } finally { setBusy(false) }
  }
  return (
    <Shell title="Reset your password" subtitle="We'll send a reset link to your email.">
      {res ? (
        <div className="space-y-3">
          <Alert kind={res.demo_mode ? 'warning' : 'success'} title={res.demo_mode ? 'Development demo mode' : 'Check your inbox'}>{res.message}</Alert>
          {res.reset_link && <a className="btn-primary w-full" href={res.reset_link}><KeyRound className="h-4 w-4" />Open reset link</a>}
          <Link to="/login" className="btn-ghost w-full">Back to login</Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Field label="Email" error={err}><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus /></Field>
          <button className="btn-primary w-full py-3" disabled={busy}>{busy ? <Spinner className="h-4 w-4" /> : <Mail className="h-4 w-4" />}Send reset link</button>
          <Link to="/login" className="block text-center text-sm text-muted">Back to login</Link>
        </form>
      )}
    </Shell>
  )
}

export function ResetPassword() {
  const [params] = useSearchParams()
  const nav = useNavigate()
  const [pw, setPw] = useState({ a: '', b: '' })
  const [err, setErr] = useState(null)
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const token = params.get('token')
  const submit = async (e) => {
    e.preventDefault()
    if (pw.a.length < 8 || !/[A-Za-z]/.test(pw.a) || !/\d/.test(pw.a)) return setErr('At least 8 characters with a letter and a number')
    if (pw.a !== pw.b) return setErr('Passwords do not match')
    setBusy(true); setErr(null)
    try { await api.post('/api/auth/reset-password', { token, new_password: pw.a }); setDone(true); setTimeout(() => nav('/login'), 1800) } catch (ex) { setErr(ex.message) } finally { setBusy(false) }
  }
  if (!token) return <Shell title="Invalid link"><Alert kind="error">This reset link is missing its token.</Alert></Shell>
  return (
    <Shell title="Choose a new password">
      {done ? <Alert kind="success">Password updated. Redirecting to login…</Alert> : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Field label="New password"><PasswordInput autoComplete="new-password" value={pw.a} onChange={(e) => setPw({ ...pw, a: e.target.value })} /></Field>
          <Field label="Confirm new password"><PasswordInput autoComplete="new-password" value={pw.b} onChange={(e) => setPw({ ...pw, b: e.target.value })} /></Field>
          {err && <Alert kind="error">{err}</Alert>}
          <button className="btn-primary w-full py-3" disabled={busy}>{busy && <Spinner className="h-4 w-4" />}Update password</button>
        </form>
      )}
    </Shell>
  )
}
