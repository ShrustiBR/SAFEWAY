import { useState } from 'react'
import { Building2, Camera, ChevronDown, Clock, Database, ExternalLink, MoonStar, Route as RouteIcon, Store, ThumbsUp, TriangleAlert, Bus } from 'lucide-react'
import { ScoreBadge } from '../components/ui'
import { band, km, mins } from '../safety/format'

const TAG_STYLE = {
  Recommended: 'bg-accent text-[#06231a]',
  'Highest Night Score': 'bg-safe/20 text-safe',
  Fastest: 'bg-info/20 text-info',
  'Generated variant': 'bg-panel2 text-muted',
}

export function ScoreBreakdown({ route }) {
  return (
    <div className="space-y-2">
      {Object.entries(route.breakdown).map(([k, b]) => (
        <div key={k}>
          <div className="flex justify-between text-xs mb-1">
            <span className={b.available ? '' : 'text-muted line-through'}>{b.label}</span>
            <span className="text-muted">{b.available ? `${Math.round(b.value)} · weight ${Math.round(b.weight * 100)}%` : 'no data – excluded'}</span>
          </div>
          <div className="h-2 rounded-full bg-bg/70 overflow-hidden">
            {b.available && <div className="h-full rounded-full" style={{ width: `${Math.max(2, b.value)}%`, background: band(b.value).color }} />}
          </div>
        </div>
      ))}
      {route.night_score == null ? (
        <p className="text-[11px] text-caution pt-1">Not enough environmental data loaded for this area, so no overall score is shown (never a fake 0).</p>
      ) : (
        <p className="text-[11px] text-muted pt-1">
          Avg segment {Math.round(route.base_segment_mean)} × spread {route.distribution_factor} − dark-gap penalty {route.gap_penalty} = <b className="text-ink">{Math.round(route.night_score)}</b>
        </p>
      )}
    </div>
  )
}

export function SegmentStrip({ route }) {
  const total = route.segments.reduce((a, s) => a + s.length_m, 0) || 1
  return (
    <div>
      <div className="flex h-3 rounded-full overflow-hidden ring-1 ring-line" aria-label="Segment-level scores from start to destination">
        {route.segments.map((s, i) => (
          <div key={i} title={`${Math.round(s.score)} · ${s.open_venues} open · ${s.road_class || 'road ?'}${s.dark ? ' · DARK' : ''}`}
            style={{
              width: `${(s.length_m / total) * 100}%`, backgroundColor: band(s.score).color,
              backgroundImage: s.dark ? 'repeating-linear-gradient(45deg, transparent 0 3px, rgba(0,0,0,.5) 3px 6px)' : 'none',
            }} />
        ))}
      </div>
      <div className="flex justify-between text-[10px] text-muted mt-1"><span>Start</span><span>Segment scores (striped = dark gap)</span><span>End</span></div>
    </div>
  )
}

export default function RouteCard({ route, selected, onSelect, fastestDuration }) {
  const [open, setOpen] = useState(false)
  const extra = Math.round((route.duration_s - fastestDuration) / 60)
  return (
    <div className={`card p-4 transition cursor-pointer ${selected ? 'ring-2 ring-accent border-accent/60' : 'hover:border-line'}`}
      onClick={() => onSelect(route.id)} role="button" tabIndex={0} aria-pressed={selected}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onSelect(route.id)}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap gap-1 mb-1.5">
            {route.tags.map((t) => <span key={t} className={`chip ${TAG_STYLE[t] || 'bg-panel2'}`}>{t}</span>)}
          </div>
          <h3 className="font-bold truncate">{route.name}</h3>
          <div className="flex items-center gap-3 text-sm text-muted mt-0.5">
            <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" />{mins(route.duration_s)}</span>
            <span className="flex items-center gap-1"><RouteIcon className="h-3.5 w-3.5" />{km(route.distance_m)}</span>
            {extra > 0 && <span className="text-xs">+{extra} min</span>}
          </div>
        </div>
        <ScoreBadge score={route.night_score} />
      </div>

      <div className="grid grid-cols-2 gap-2 mt-3 text-xs">
        <Stat icon={Store} label="Open establishments" value={route.open_establishments} />
        <Stat icon={Building2} label="Assistance nearby" value={route.assistance_nearby} />
        <Stat icon={MoonStar} label="Dark gaps" value={route.dark_gap_count ? `${route.dark_gap_count} · ${km(route.dark_gap_total_m)}` : 'None found'}
          warn={route.dark_gap_count > 0} />
        <Stat icon={Database} label="Data confidence" value={route.confidence} warn={route.confidence === 'Low'} />
        <Stat icon={Camera} label="Mapped CCTV" value={route.cameras_nearby} />
        <Stat icon={Bus} label="Transit points" value={route.transit_points} />
      </div>

      <div className="mt-3"><SegmentStrip route={route} /></div>

      {route.google_maps_url && (
        <a href={route.google_maps_url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}
          className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-info">
          <ExternalLink className="h-3.5 w-3.5" />Open this route in Google Maps
        </a>
      )}
      <button type="button" className="mt-3 flex items-center gap-1 text-xs font-semibold text-accent"
        onClick={(e) => { e.stopPropagation(); setOpen((o) => !o) }} aria-expanded={open}>
        <ChevronDown className={`h-4 w-4 transition ${open ? 'rotate-180' : ''}`} /> {open ? 'Hide' : 'Show'} score breakdown, advantages & limitations
      </button>
      {open && (
        <div className="mt-3 space-y-4 animate-rise" onClick={(e) => e.stopPropagation()}>
          <ScoreBreakdown route={route} />
          {route.advantages.length > 0 && (
            <ul className="space-y-1">{route.advantages.map((a) => <li key={a} className="flex gap-2 text-xs"><ThumbsUp className="h-3.5 w-3.5 text-safe shrink-0 mt-0.5" />{a}</li>)}</ul>
          )}
          {route.limitations.length > 0 && (
            <ul className="space-y-1">{route.limitations.map((a) => <li key={a} className="flex gap-2 text-xs"><TriangleAlert className="h-3.5 w-3.5 text-caution shrink-0 mt-0.5" />{a}</li>)}</ul>
          )}
          <p className="text-[11px] text-muted">{route.explanation}</p>
        </div>
      )}
    </div>
  )
}

function Stat({ icon: Icon, label, value, warn }) {
  return (
    <div className="flex items-center gap-2 rounded-lg bg-bg/50 px-2.5 py-1.5">
      <Icon className={`h-3.5 w-3.5 shrink-0 ${warn ? 'text-caution' : 'text-muted'}`} />
      <div className="min-w-0"><div className="text-muted text-[10px] leading-tight truncate">{label}</div><div className="font-semibold">{value ?? '–'}</div></div>
    </div>
  )
}
