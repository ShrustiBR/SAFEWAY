// Client-side geometry for live tracking (coords are [lon, lat]).
const R = 6371000
const rad = (d) => (d * Math.PI) / 180

export function haversine(a, b) {
  const dLat = rad(b[1] - a[1])
  const dLon = rad(b[0] - a[0])
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

function project(p, a, b) {
  const k = Math.cos(rad(p[1]))
  const ax = (a[0] - p[0]) * k, ay = a[1] - p[1]
  const bx = (b[0] - p[0]) * k, by = b[1] - p[1]
  const dx = bx - ax, dy = by - ay
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2))
  const px = ax + t * dx, py = ay + t * dy
  return { t, dist: Math.sqrt(px * px + py * py) * (Math.PI / 180) * R }
}

/** Nearest point on line: distance off-route (m), segment index, and metres remaining to the end. */
export function locateOnRoute(p, line) {
  if (!line || line.length < 2) return { offRoute: Infinity, remaining: null, index: 0 }
  let best = { dist: Infinity, i: 0, t: 0 }
  for (let i = 0; i < line.length - 1; i++) {
    const r = project(p, line[i], line[i + 1])
    if (r.dist < best.dist) best = { dist: r.dist, i, t: r.t }
  }
  const segLen = haversine(line[best.i], line[best.i + 1])
  let remaining = segLen * (1 - best.t)
  for (let i = best.i + 1; i < line.length - 1; i++) remaining += haversine(line[i], line[i + 1])
  return { offRoute: best.dist, remaining, index: best.i }
}

export function boundsOf(lines) {
  let w = 180, s = 90, e = -180, n = -90
  lines.forEach((l) => l.forEach(([x, y]) => { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y) }))
  return [[w, s], [e, n]]
}
