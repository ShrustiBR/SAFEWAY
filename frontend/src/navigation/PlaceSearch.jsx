import { useEffect, useRef, useState } from 'react'
import { Crosshair, MapPin, Search, X } from 'lucide-react'
import { api, qs } from '../services/api'
import { Spinner } from '../components/ui'

/** Autocomplete place input (Photon via backend). `near` biases results. */
export default function PlaceSearch({ value, onChange, placeholder, near, icon = 'pin', onUseLocation, locating, autoFocus }) {
  const [text, setText] = useState(value?.label || '')
  const [results, setResults] = useState([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [active, setActive] = useState(-1)
  const timer = useRef(null)
  const ctrl = useRef(null)

  useEffect(() => { setText(value?.label || '') }, [value?.label])

  const search = (q) => {
    clearTimeout(timer.current)
    if (q.trim().length < 3) { setResults([]); setLoading(false); return }
    timer.current = setTimeout(async () => {
      ctrl.current?.abort()
      ctrl.current = new AbortController()
      setLoading(true); setError(null)
      try {
        const r = await api.get(`/api/geo/search?${qs({ q, lat: near?.lat, lon: near?.lon })}`, { signal: ctrl.current.signal })
        setResults(r.results || []); setOpen(true); setActive(-1)
      } catch (e) {
        if (e.name !== 'AbortError') { setError(e.message); setResults([]) }
      } finally { setLoading(false) }
    }, 350)
  }

  const pick = async (r) => {
    setOpen(false); setResults([])
    const label = r.label + (r.sublabel ? `, ${r.sublabel.split(',')[0]}` : '')
    if (r.lat == null && r.place_id) {
      setLoading(true)
      try {
        const d = await api.get(`/api/geo/place/${encodeURIComponent(r.place_id)}`)
        onChange({ lat: d.lat, lon: d.lon, label })
      } catch (e) { setError(e.message); setOpen(true) } finally { setLoading(false) }
      return
    }
    onChange({ lat: r.lat, lon: r.lon, label })
  }

  const onKey = (e) => {
    if (!open || !results.length) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, results.length - 1)) }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)) }
    if (e.key === 'Enter' && active >= 0) { e.preventDefault(); pick(results[active]) }
    if (e.key === 'Escape') setOpen(false)
  }

  const Icon = icon === 'origin' ? Crosshair : icon === 'search' ? Search : MapPin
  return (
    <div className="relative">
      <div className="relative">
        <Icon className={`absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 ${icon === 'origin' ? 'text-accent' : 'text-danger'}`} />
        <input className="input pl-9 pr-16" value={text} placeholder={placeholder} autoFocus={autoFocus}
          role="combobox" aria-expanded={open} aria-autocomplete="list"
          onChange={(e) => { setText(e.target.value); search(e.target.value); if (value) onChange(null) }}
          onFocus={() => results.length && setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} onKeyDown={onKey} />
        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
          {loading && <Spinner className="h-4 w-4 text-muted" />}
          {text && !loading && (
            <button type="button" className="p-1 rounded-md hover:bg-panel2 text-muted" aria-label="Clear"
              onClick={() => { setText(''); setResults([]); onChange(null) }}><X className="h-4 w-4" /></button>
          )}
          {onUseLocation && (
            <button type="button" onClick={onUseLocation} className="p-1 rounded-md hover:bg-panel2 text-info" title="Use my current location"
              aria-label="Use my current location">{locating ? <Spinner className="h-4 w-4" /> : <Crosshair className="h-4 w-4" />}</button>
          )}
        </div>
      </div>
      {open && (results.length > 0 || error) && (
        <ul className="absolute z-30 mt-1.5 w-full card p-1 max-h-72 overflow-auto scrollbar-thin" role="listbox">
          {error && <li className="px-3 py-2 text-sm text-danger">{error}</li>}
          {results.map((r, i) => (
            <li key={r.place_id || `${r.lat},${r.lon},${i}`} role="option" aria-selected={i === active}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(r)}
                className={`w-full text-left px-3 py-2 rounded-lg flex gap-2.5 ${i === active ? 'bg-panel2' : 'hover:bg-panel2'}`}>
                <MapPin className="h-4 w-4 mt-0.5 text-muted shrink-0" />
                <span className="min-w-0"><span className="block text-sm font-medium truncate">{r.label}</span>
                  <span className="block text-xs text-muted truncate">{r.sublabel}</span></span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
