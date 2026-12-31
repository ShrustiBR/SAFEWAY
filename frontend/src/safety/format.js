// Shared formatting + score banding. Colour is never the only signal:
// every band also has a label and an icon name.
export const BANDS = [
  { min: 70, key: 'safe', label: 'Strong indicators', short: 'Strong', color: '#00C853', icon: 'ShieldCheck' },
  { min: 50, key: 'moderate', label: 'Moderate indicators', short: 'Moderate', color: '#FFD600', icon: 'Shield' },
  { min: 30, key: 'caution', label: 'Caution – limited activity', short: 'Caution', color: '#FF9100', icon: 'ShieldAlert' },
  { min: 0, key: 'danger', label: 'Low indicators / concerns', short: 'Low', color: '#FF1744', icon: 'ShieldX' },
]
export const band = (score) => BANDS.find((b) => (score ?? 0) >= b.min) || BANDS[3]

export const km = (m) => (m == null ? '–' : m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`)
export const mins = (s) => {
  if (s == null) return '–'
  const m = Math.round(s / 60)
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`
}
export const timeOf = (d) => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
export const dateTime = (d) => new Date(d).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
export const ago = (d) => {
  if (!d) return 'unknown'
  const s = (Date.now() - new Date(d).getTime()) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return `${Math.round(s / 86400)} d ago`
}

// Local ISO string with timezone offset (backend uses the user's wall clock for opening hours).
export function localIso(date = new Date()) {
  const pad = (n) => String(Math.abs(Math.floor(n))).padStart(2, '0')
  const off = -date.getTimezoneOffset()
  const sign = off >= 0 ? '+' : '-'
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:00${sign}${pad(off / 60)}:${pad(off % 60)}`
}

export const CATEGORY_META = {
  hospital: { label: 'Hospital', color: '#FF1744', glyph: 'H' },
  clinic: { label: 'Clinic', color: '#FF5C8A', glyph: '+' },
  police: { label: 'Police', color: '#2979FF', glyph: 'P' },
  pharmacy: { label: 'Pharmacy', color: '#00C853', glyph: '+' },
  fuel: { label: 'Petrol station', color: '#FF9100', glyph: 'F' },
  assistance_point: { label: 'Verified assistance point', color: '#20C997', glyph: '✓' },
  shop: { label: 'Shop / venue', color: '#B388FF', glyph: 'S' },
  restaurant: { label: 'Restaurant', color: '#B388FF', glyph: 'S' },
  transit: { label: 'Public transport', color: '#18FFFF', glyph: 'B' },
  cctv: { label: 'Mapped CCTV', color: '#FFD600', glyph: 'C' },
  report: { label: 'Community report', color: '#FF1744', glyph: '!' },
}

export const REPORT_CATEGORIES = [
  { value: 'broken_streetlight', label: 'Broken streetlight' },
  { value: 'poorly_lit', label: 'Poorly lit road' },
  { value: 'isolated_street', label: 'Isolated street' },
  { value: 'road_blockage', label: 'Road blockage' },
  { value: 'harassment', label: 'Harassment concern' },
  { value: 'unsafe_infrastructure', label: 'Unsafe infrastructure' },
]
export const reportLabel = (v) => REPORT_CATEGORIES.find((c) => c.value === v)?.label || v

export const RELATIONSHIPS = ['father', 'mother', 'brother', 'sister', 'family', 'friend', 'partner', 'colleague', 'other']
export const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ') : '')
