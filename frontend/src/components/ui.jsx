import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Info, Loader2, X, ShieldCheck, Shield, ShieldAlert, ShieldX } from 'lucide-react'
import { band } from '../safety/format'

export function Spinner({ className = 'h-5 w-5' }) {
  return <Loader2 className={`animate-spin ${className}`} aria-label="Loading" />
}

export function Card({ className = '', children, ...rest }) {
  return <div className={`card ${className}`} {...rest}>{children}</div>
}

export function SectionTitle({ icon: Icon, title, subtitle, action }) {
  return (
    <div className="flex items-start justify-between gap-3 mb-3">
      <div className="flex items-center gap-2.5">
        {Icon && <span className="grid place-items-center h-9 w-9 rounded-xl bg-accent/15 text-accent"><Icon className="h-5 w-5" /></span>}
        <div>
          <h2 className="font-bold text-[15px] leading-tight">{title}</h2>
          {subtitle && <p className="text-xs text-muted mt-0.5">{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  )
}

export function Alert({ kind = 'info', title, children, className = '' }) {
  const map = {
    info: ['border-info/50 bg-info/10 text-ink', Info, 'text-info'],
    success: ['border-safe/50 bg-safe/10 text-ink', CheckCircle2, 'text-safe'],
    warning: ['border-caution/60 bg-caution/10 text-ink', AlertTriangle, 'text-caution'],
    error: ['border-danger/60 bg-danger/10 text-ink', AlertTriangle, 'text-danger'],
  }
  const [cls, Icon, ic] = map[kind]
  return (
    <div role={kind === 'error' ? 'alert' : 'status'} className={`flex gap-2.5 rounded-xl border px-3.5 py-3 text-sm ${cls} ${className}`}>
      <Icon className={`h-5 w-5 shrink-0 mt-0.5 ${ic}`} />
      <div className="min-w-0">{title && <p className="font-semibold">{title}</p>}<div className="text-[13px] leading-relaxed">{children}</div></div>
    </div>
  )
}

export function Empty({ icon: Icon = Info, title, children, action }) {
  return (
    <div className="flex flex-col items-center text-center py-10 px-4">
      <span className="grid place-items-center h-12 w-12 rounded-2xl bg-panel2 text-muted mb-3"><Icon className="h-6 w-6" /></span>
      <p className="font-semibold">{title}</p>
      {children && <p className="text-sm text-muted mt-1 max-w-sm">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function Field({ label, error, hint, children }) {
  return (
    <label className="block">
      {label && <span className="label">{label}</span>}
      {children}
      {error ? <span className="block text-xs text-danger mt-1">{error}</span> : hint ? <span className="block text-xs text-muted mt-1">{hint}</span> : null}
    </label>
  )
}

export function Toggle({ checked, onChange, label, description }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-4 py-2.5 text-left">
      <span><span className="block text-sm font-medium">{label}</span>{description && <span className="block text-xs text-muted">{description}</span>}</span>
      <span className={`relative h-6 w-11 shrink-0 rounded-full transition ${checked ? 'bg-accent' : 'bg-line'}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${checked ? 'left-[22px]' : 'left-0.5'}`} />
      </span>
    </button>
  )
}

const BAND_ICONS = { ShieldCheck, Shield, ShieldAlert, ShieldX }
export function ScoreBadge({ score, size = 'md', showLabel = true }) {
  if (score == null) {
    return (
      <div className="flex items-center gap-2">
        <div className={`grid place-items-center rounded-2xl font-extrabold bg-panel2 text-muted ${size === 'lg' ? 'h-16 w-16 text-2xl' : 'h-11 w-11 text-base'}`}
          aria-label="Night Activity Score unavailable: not enough data">–</div>
        {showLabel && <div className="leading-tight"><span className="block text-xs font-bold text-muted">No data</span><span className="text-[11px] text-muted">Night Activity Score</span></div>}
      </div>
    )
  }
  const b = band(score)
  const Icon = BAND_ICONS[b.icon]
  const big = size === 'lg'
  return (
    <div className="flex items-center gap-2">
      <div className={`grid place-items-center rounded-2xl font-extrabold text-[#0b1117] ${big ? 'h-16 w-16 text-2xl' : 'h-11 w-11 text-base'}`}
        style={{ background: b.color }} aria-label={`Night Activity Score ${Math.round(score)} out of 100`}>
        {Math.round(score)}
      </div>
      {showLabel && (
        <div className="leading-tight">
          <span className="flex items-center gap-1 text-xs font-bold" style={{ color: b.color }}><Icon className="h-3.5 w-3.5" />{b.short}</span>
          <span className="text-[11px] text-muted">Night Activity Score</span>
        </div>
      )}
    </div>
  )
}

export function Modal({ open, onClose, title, children, tone = 'default', dismissable = true }) {
  useEffect(() => {
    if (!open || !dismissable) return
    const onKey = (e) => e.key === 'Escape' && onClose?.()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, dismissable, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4" role="dialog" aria-modal="true">
      <div className={`card w-full sm:max-w-md max-h-[92vh] overflow-auto rounded-b-none sm:rounded-2xl animate-rise ${tone === 'danger' ? 'border-danger/70' : ''}`}>
        <div className="flex items-center justify-between px-5 pt-4">
          <h3 className="font-bold text-lg">{title}</h3>
          {dismissable && <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-panel2" aria-label="Close"><X className="h-5 w-5" /></button>}
        </div>
        <div className="p-5 pt-3">{children}</div>
      </div>
    </div>
  )
}

// --- toasts ---
const ToastCtx = createContext(() => {})
export const useToast = () => useContext(ToastCtx)
export function ToastProvider({ children }) {
  const [items, setItems] = useState([])
  const push = useCallback((message, kind = 'info') => {
    const id = Math.random().toString(36).slice(2)
    setItems((xs) => [...xs, { id, message, kind }])
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), 4500)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed z-[120] top-4 left-1/2 -translate-x-1/2 flex flex-col gap-2 w-[min(92vw,420px)]" aria-live="polite">
        {items.map((t) => <Alert key={t.id} kind={t.kind} className="shadow-card bg-panel animate-rise">{t.message}</Alert>)}
      </div>
    </ToastCtx.Provider>
  )
}

export function Segmented({ value, onChange, options }) {
  return (
    <div className="grid gap-1 rounded-xl bg-bg/60 border border-line p-1" style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
      {options.map(({ value: v, label, icon: Icon }) => (
        <button key={v} type="button" onClick={() => onChange(v)} aria-pressed={value === v}
          className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-sm font-semibold transition ${value === v ? 'bg-accent text-[#06231a]' : 'text-muted hover:text-ink'}`}>
          {Icon && <Icon className="h-4 w-4" />}{label}
        </button>
      ))}
    </div>
  )
}
