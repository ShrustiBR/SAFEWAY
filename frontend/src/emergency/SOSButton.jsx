import { useEffect, useRef, useState } from 'react'
import { Siren } from 'lucide-react'

const HOLD_MS = 2000

/** Large hold-to-activate SOS button (prevents accidental triggers). */
export default function SOSButton({ onActivate, disabled, size = 'lg' }) {
  const [progress, setProgress] = useState(0)
  const start = useRef(null)
  const raf = useRef(null)

  const stop = () => { cancelAnimationFrame(raf.current); start.current = null; setProgress(0) }
  const tick = () => {
    const p = Math.min(1, (performance.now() - start.current) / HOLD_MS)
    setProgress(p)
    if (p >= 1) {
      stop()
      try { navigator.vibrate?.(400) } catch { /* ignore */ }
      onActivate()
    } else raf.current = requestAnimationFrame(tick)
  }
  const begin = (e) => {
    if (disabled) return
    e.preventDefault()
    start.current = performance.now()
    raf.current = requestAnimationFrame(tick)
  }
  useEffect(() => () => cancelAnimationFrame(raf.current), [])

  const dim = size === 'lg' ? 'h-52 w-52 sm:h-60 sm:w-60' : 'h-32 w-32'
  const r = 46, c = 2 * Math.PI * r
  return (
    <div className="flex flex-col items-center gap-3 select-none">
      <button type="button" disabled={disabled}
        onPointerDown={begin} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
        onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !start.current) begin(e) }}
        onKeyUp={stop} onContextMenu={(e) => e.preventDefault()}
        aria-label="SOS. Press and hold for 2 seconds to send an emergency alert"
        className={`relative ${dim} rounded-full bg-danger text-white shadow-glow grid place-items-center touch-none disabled:opacity-50 focus:outline-none focus-visible:ring-4 focus-visible:ring-white/60`}>
        <span className="absolute inset-0 rounded-full bg-danger animate-pulsering" />
        <svg className="absolute inset-0 -rotate-90" viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r={r} fill="none" stroke="rgba(255,255,255,.25)" strokeWidth="5" />
          <circle cx="50" cy="50" r={r} fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round"
            strokeDasharray={c} strokeDashoffset={c * (1 - progress)} />
        </svg>
        <span className="relative flex flex-col items-center">
          <Siren className={size === 'lg' ? 'h-14 w-14' : 'h-9 w-9'} />
          <span className={`font-black tracking-widest ${size === 'lg' ? 'text-4xl' : 'text-xl'}`}>SOS</span>
        </span>
      </button>
      <p className="text-sm text-muted">{progress > 0 ? 'Keep holding…' : 'Press and hold for 2 seconds'}</p>
    </div>
  )
}
