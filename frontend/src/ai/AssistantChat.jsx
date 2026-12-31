import { useEffect, useRef, useState } from 'react'
import { Bot, Send, Sparkles } from 'lucide-react'
import { api } from '../services/api'
import { Spinner } from '../components/ui'
import { useJourney } from '../hooks/useJourney'

const SUGGESTIONS = [
  'Why is this route recommended?', 'Which route has fewer dark gaps?', 'Find the nearest hospital',
  'Find a nearby assistance point', 'Explain the Night Activity Score', 'Suggest an alternative route',
  'What are the limitations of this route?',
]

export function buildContext(plan, selectedRouteId, nearby) {
  return {
    mode: plan?.mode, departure_time: plan?.departure_time,
    origin: plan?.origin?.label, destination: plan?.destination?.label, selected_route_id: selectedRouteId,
    routes: (plan?.routes || []).map((r) => ({
      id: r.id, name: r.name, label: r.tags.join(', '), night_score: r.night_score, confidence: r.confidence,
      distance_m: r.distance_m, duration_s: r.duration_s, dark_gap_count: r.dark_gap_count, longest_dark_gap_m: r.longest_dark_gap_m,
      dark_gap_total_m: r.dark_gap_total_m, open_establishments: r.open_establishments, assistance_nearby: r.assistance_nearby,
      cameras_nearby: r.cameras_nearby, main_road_share: r.main_road_share, advantages: r.advantages, limitations: r.limitations,
      missing_data: r.missing_data, explanation: r.explanation,
    })),
    nearby: (nearby || []).slice(0, 15).map((n) => ({ name: n.name, category: n.category, distance_m: n.distance_m, open_now: n.open_now,
      verified: n.verified, phone: n.phone, opening_hours: n.opening_hours, address: n.address })),
    weather: plan?.weather, data_status: plan?.data_status,
  }
}

export default function AssistantChat({ className = '' }) {
  const { plan, selectedRouteId, nearby } = useJourney()
  const [msgs, setMsgs] = useState([{ role: 'assistant', content: 'Hi! I answer using your current route comparison and nearby-facility data. I never invent places, hours or safety claims.' }])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [engine, setEngine] = useState(null)
  const end = useRef(null)
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [msgs])

  const send = async (q) => {
    const message = (q ?? text).trim()
    if (!message || busy) return
    setText('')
    const history = msgs.slice(-6)
    setMsgs((m) => [...m, { role: 'user', content: message }])
    setBusy(true)
    try {
      const r = await api.post('/api/ai/chat', { message, context: buildContext(plan, selectedRouteId, nearby), history })
      setEngine(r.engine)
      setMsgs((m) => [...m, { role: 'assistant', content: r.reply }])
    } catch (e) {
      setMsgs((m) => [...m, { role: 'assistant', content: `Sorry, I couldn't answer: ${e.message}`, error: true }])
    } finally { setBusy(false) }
  }

  return (
    <div className={`flex flex-col min-h-0 ${className}`}>
      <div className="flex items-center gap-2 text-xs text-muted mb-2">
        <Sparkles className="h-3.5 w-3.5 text-accent" />
        {plan ? `Using ${plan.routes.length} planned route(s)` : 'No route planned yet'} · {nearby?.length ? `${nearby.length} nearby facilities` : 'no nearby data'}
        {engine && <span className="ml-auto truncate">Engine: {engine}</span>}
      </div>
      <div className="flex-1 overflow-y-auto scrollbar-thin space-y-3 pr-1 min-h-[240px]">
        {msgs.map((m, i) => (
          <div key={i} className={`flex gap-2 ${m.role === 'user' ? 'justify-end' : ''}`}>
            {m.role === 'assistant' && <span className="grid place-items-center h-8 w-8 rounded-xl bg-accent/15 text-accent shrink-0"><Bot className="h-4 w-4" /></span>}
            <div className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap leading-relaxed ${m.role === 'user' ? 'bg-accent text-[#06231a] font-medium' : m.error ? 'bg-danger/10 border border-danger/40' : 'bg-panel2'}`}>{m.content}</div>
          </div>
        ))}
        {busy && <div className="flex gap-2 items-center text-muted text-sm"><Spinner className="h-4 w-4" />Thinking…</div>}
        <div ref={end} />
      </div>
      <div className="flex gap-1.5 overflow-x-auto scrollbar-thin py-2">
        {SUGGESTIONS.map((s) => <button key={s} onClick={() => send(s)} className="chip whitespace-nowrap bg-panel2 text-muted hover:text-ink normal-case tracking-normal font-medium">{s}</button>)}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); send() }} className="flex gap-2">
        <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask about your routes…" maxLength={1000} />
        <button className="btn-primary !px-3" disabled={busy || !text.trim()} aria-label="Send"><Send className="h-4 w-4" /></button>
      </form>
    </div>
  )
}
