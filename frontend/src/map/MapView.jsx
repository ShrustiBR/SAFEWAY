import { useEffect, useRef, useState } from 'react'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { band, CATEGORY_META, cap, reportLabel } from '../safety/format'
import { boundsOf } from '../safety/geo'
import { useAuth } from '../hooks/useAuth'
import { API_BASE, getMapConfig } from '../services/api'

// OpenStreetMap is the no-key fallback. If the backend's Google Map Tiles API
// is enabled, the Google basemap is swapped in after /api/maps/config responds.
// This avoids CARTO's API-key watermark when Google tiles are unavailable.
const TILES = {
  dark: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
  light: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
}
const ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
const EMPTY = { type: 'FeatureCollection', features: [] }

function baseStyle(theme) {
  return {
    version: 8,
    sources: { base: { type: 'raster', tiles: TILES[theme] || TILES.dark, tileSize: 256, attribution: ATTRIBUTION, maxzoom: 19 } },
    layers: [{ id: 'base', type: 'raster', source: 'base' }],
  }
}

// Draw a round pin with a glyph on canvas -> map image (distinct icon + colour per category).
function makeIcon(color, glyph, size = 44) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')
  g.beginPath(); g.arc(size / 2, size / 2, size / 2 - 3, 0, Math.PI * 2)
  g.fillStyle = color; g.fill()
  g.lineWidth = 3; g.strokeStyle = '#ffffff'; g.stroke()
  g.fillStyle = '#0b1117'; g.font = `800 ${Math.round(size * 0.45)}px Inter, Arial, sans-serif`
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(glyph, size / 2, size / 2 + 1)
  return g.getImageData(0, 0, size, size)
}

const pt = (lon, lat, props) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: props })
const ln = (coords, props) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: props })

function poiFeatures(pois, layers) {
  if (!pois) return EMPTY
  const feats = []
  const want = (k) => !layers || layers[k] !== false
  ;(pois.assistance || []).forEach((p) => {
    const key = p.verified ? 'assistance_point' : p.category
    const layerKey = ['hospital', 'clinic'].includes(p.category) ? 'hospitals' : p.category === 'police' ? 'police'
      : ['pharmacy'].includes(p.category) ? 'pharmacies' : p.category === 'fuel' ? 'fuel' : 'assistance'
    if (want(layerKey) || (p.verified && want('assistance'))) feats.push(pt(p.lon, p.lat, { ...p, icon: `ic-${key in CATEGORY_META ? key : 'clinic'}`, kind: key }))
  })
  if (want('shops')) (pois.venues || []).filter((v) => !layers?.openOnly || v.open_now === true)
    .forEach((p) => feats.push(pt(p.lon, p.lat, { ...p, icon: 'ic-shop', kind: 'shop' })))
  if (want('transit')) (pois.transit || []).forEach((p) => feats.push(pt(p.lon, p.lat, { ...p, icon: 'ic-transit', kind: 'transit' })))
  if (want('cctv')) (pois.cameras || []).forEach((p) => feats.push(pt(p.lon, p.lat, { ...p, icon: 'ic-cctv', kind: 'cctv' })))
  if (want('reports')) (pois.reports || []).forEach((r) => feats.push(pt(r.lon, r.lat, { ...r, name: reportLabel(r.category), icon: 'ic-report', kind: 'report' })))
  return { type: 'FeatureCollection', features: feats }
}

function popupHtml(p) {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
  if (p.kind === 'report') {
    return `<div style="font-size:13px;line-height:1.45">
      <div style="font-weight:800;color:#FF1744">⚠ ${esc(reportLabel(p.category))}</div>
      <div style="margin:4px 0">${esc(p.description)}</div>
      <div style="color:rgb(var(--muted));font-size:11px">Status: <b>${esc(cap(p.status))}</b> · ${esc(p.confirmations)} confirmation(s)</div></div>`
  }
  const meta = CATEGORY_META[p.kind] || CATEGORY_META[p.category] || { label: cap(p.subtype || p.category) }
  const open = p.open_now === true || p.open_now === 'true' ? '<span style="color:#00C853;font-weight:700">● Open now</span>'
    : p.open_now === false || p.open_now === 'false' ? '<span style="color:#FF9100;font-weight:700">● Closed now</span>'
      : '<span style="color:rgb(var(--muted))">● Hours unknown</span>'
  const verified = p.verified === true || p.verified === 'true'
  return `<div style="font-size:13px;line-height:1.5">
    <div style="font-weight:800;font-size:14px">${esc(p.name || 'Unnamed ' + meta.label.toLowerCase())}</div>
    <div style="color:rgb(var(--muted));font-size:12px">${esc(meta.label)}${p.subtype && p.subtype !== p.category ? ' · ' + esc(cap(p.subtype)) : ''}</div>
    ${p.kind === 'cctv' ? '<div style="font-size:11px;color:rgb(var(--muted));margin-top:4px">Publicly mapped camera. Presence does not guarantee monitoring.</div>' : ''}
    ${p.kind !== 'cctv' && p.kind !== 'transit' ? `<div style="margin-top:4px">${open}</div>` : ''}
    ${p.opening_hours ? `<div style="font-size:12px">Hours: ${esc(p.opening_hours)}</div>` : ''}
    ${p.address ? `<div style="font-size:12px">${esc(p.address)}</div>` : ''}
    ${p.phone ? `<div style="font-size:12px"><a style="color:#2979FF" href="tel:${esc(p.phone)}">${esc(p.phone)}</a></div>` : ''}
    <div style="font-size:10px;color:rgb(var(--muted));margin-top:6px">${verified ? '✓ SAFEWAY verified partner' : 'Source: OpenStreetMap (not verified)'}</div></div>`
}

function markerEl(kind) {
  const el = document.createElement('div')
  if (kind === 'user') {
    el.innerHTML = '<div style="position:relative;width:22px;height:22px"><span style="position:absolute;inset:-8px;border-radius:999px;background:rgba(41,121,255,.35)" class="animate-pulsering"></span><span style="position:absolute;inset:0;border-radius:999px;background:#2979FF;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.4)"></span></div>'
  } else {
    const color = kind === 'origin' ? '#20C997' : '#FF1744'
    el.innerHTML = `<svg width="34" height="44" viewBox="0 0 34 44"><path d="M17 1C8 1 1 8 1 17c0 12 16 26 16 26s16-14 16-26C33 8 26 1 17 1z" fill="${color}" stroke="#fff" stroke-width="2.5"/><circle cx="17" cy="17" r="6" fill="#fff"/></svg>`
    el.style.transform = 'translateY(-20px)'
  }
  el.setAttribute('aria-label', kind === 'user' ? 'Your current location' : kind === 'origin' ? 'Start' : 'Destination')
  return el
}

export default function MapView({
  center = [77.5946, 12.9716], zoom = 12, routes = [], selectedRouteId, onSelectRoute,
  origin, destination, userPos, pois, layers, heatmap = false, trail, fitKey, onClick, onMoveEnd, className = '',
}) {
  const box = useRef(null)
  const map = useRef(null)
  const markers = useRef({})
  const cb = useRef({})
  cb.current = { onSelectRoute, onClick, onMoveEnd }
  const [ready, setReady] = useState(false)
  const { theme } = useAuth()

  useEffect(() => {
    const m = new maplibregl.Map({ container: box.current, style: baseStyle(theme), center, zoom, attributionControl: false, maxPitch: 0 })
    map.current = m
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
    m.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right')
    m.on('load', () => {
      Object.entries(CATEGORY_META).forEach(([k, v]) => m.addImage(`ic-${k}`, makeIcon(v.color, v.glyph), { pixelRatio: 2 }))
      m.addSource('heat', { type: 'geojson', data: EMPTY })
      m.addSource('routes', { type: 'geojson', data: EMPTY })
      m.addSource('segments', { type: 'geojson', data: EMPTY })
      m.addSource('gaps', { type: 'geojson', data: EMPTY })
      m.addSource('trail', { type: 'geojson', data: EMPTY })
      m.addSource('lamps', { type: 'geojson', data: EMPTY })
      m.addSource('pois', { type: 'geojson', data: EMPTY })
      m.addLayer({ id: 'heat', type: 'heatmap', source: 'heat', maxzoom: 18, paint: {
        'heatmap-weight': ['coalesce', ['get', 'w'], 1],
        'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 11, 0.6, 16, 1.6],
        'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 11, 10, 16, 34],
        'heatmap-opacity': 0.55,
        'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(0,0,0,0)', 0.2, '#FF9100', 0.5, '#FFD600', 0.8, '#00C853', 1, '#20C997'],
      } })
      m.addLayer({ id: 'routes-casing', type: 'line', source: 'routes', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#0b1117', 'line-width': 9, 'line-opacity': 0.7 } })
      m.addLayer({ id: 'routes-line', type: 'line', source: 'routes', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#8EA4B8', 'line-width': 5, 'line-opacity': 0.85 } })
      m.addLayer({ id: 'seg-casing', type: 'line', source: 'segments', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': 11 } })
      m.addLayer({ id: 'seg-line', type: 'line', source: 'segments', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': 7 } })
      m.addLayer({ id: 'gaps-line', type: 'line', source: 'gaps', layout: { 'line-cap': 'butt' },
        paint: { 'line-color': '#FF1744', 'line-width': 4, 'line-dasharray': [1.2, 1.2], 'line-offset': 9 } })
      m.addLayer({ id: 'trail-line', type: 'line', source: 'trail', paint: { 'line-color': '#2979FF', 'line-width': 4, 'line-opacity': 0.8 } })
      m.addLayer({ id: 'lamps', type: 'circle', source: 'lamps', minzoom: 14,
        paint: { 'circle-radius': 3, 'circle-color': '#FFE57F', 'circle-opacity': 0.9, 'circle-stroke-width': 0 } })
      m.addLayer({ id: 'pois', type: 'symbol', source: 'pois',
        layout: { 'icon-image': ['get', 'icon'], 'icon-size': ['interpolate', ['linear'], ['zoom'], 11, 0.55, 16, 0.85], 'icon-allow-overlap': true,
          'symbol-sort-key': ['match', ['get', 'kind'], 'report', 0, 'hospital', 1, 'police', 1, 'assistance_point', 1, 5] } })

      const pointer = (id) => { m.on('mouseenter', id, () => { m.getCanvas().style.cursor = 'pointer' }); m.on('mouseleave', id, () => { m.getCanvas().style.cursor = '' }) }
      ;['pois', 'routes-line'].forEach(pointer)
      m.on('click', 'pois', (e) => {
        const f = e.features?.[0]
        if (!f) return
        new maplibregl.Popup({ offset: 14, maxWidth: '280px' }).setLngLat(f.geometry.coordinates).setHTML(popupHtml(f.properties)).addTo(m)
      })
      m.on('click', 'routes-line', (e) => { const id = e.features?.[0]?.properties?.id; if (id && cb.current.onSelectRoute) cb.current.onSelectRoute(Number(id)) })
      m.on('click', (e) => {
        const hit = m.queryRenderedFeatures(e.point, { layers: ['pois', 'routes-line'] })
        if (!hit.length && cb.current.onClick) cb.current.onClick({ lat: e.lngLat.lat, lon: e.lngLat.lng })
      })
      m.on('moveend', () => {
        if (!cb.current.onMoveEnd) return
        const b = m.getBounds()
        cb.current.onMoveEnd({ south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast(), zoom: m.getZoom() })
      })
      setReady(true)
      if (cb.current.onMoveEnd) m.fire('moveend')
    })
    const ro = new ResizeObserver(() => m.resize())
    ro.observe(box.current)
    return () => { ro.disconnect(); m.remove(); map.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // basemap: Google (proxied through our backend) when available, CARTO otherwise; theme swaps tiles in place
  useEffect(() => {
    if (!ready) return
    let cancelled = false
    getMapConfig().then((cfg) => {
      const m = map.current
      if (cancelled || !m) return
      if (cfg.google_tiles) {
        const origin = API_BASE.startsWith('http') ? API_BASE : `${window.location.origin}${API_BASE}`
        const tiles = [`${origin}/api/maps/tiles/${theme === 'light' ? 'light' : 'dark'}/{z}/{x}/{y}`]
        if (!m.getSource('gbase')) {
          m.addSource('gbase', { type: 'raster', tiles, tileSize: 256, maxzoom: 22, attribution: 'Map data © Google' })
          m.addLayer({ id: 'gbase', type: 'raster', source: 'gbase' }, 'heat')
          if (m.getLayer('base')) m.setLayoutProperty('base', 'visibility', 'none')
        } else m.getSource('gbase').setTiles(tiles)
      } else {
        const src = m.getSource('base')
        if (src?.setTiles) src.setTiles(TILES[theme] || TILES.dark)
      }
    })
    return () => { cancelled = true }
  }, [theme, ready])

  // routes & segment colouring
  useEffect(() => {
    if (!ready) return
    const m = map.current
    const others = routes.filter((r) => r.id !== selectedRouteId)
    m.getSource('routes').setData({ type: 'FeatureCollection', features: others.map((r) => ln(r.geometry, { id: r.id })) })
    const sel = routes.find((r) => r.id === selectedRouteId)
    const segs = sel?.segments?.length && !sel.insufficient_data
      ? sel.segments.map((s) => ln(s.coords, { color: band(s.score).color, score: s.score }))
      : sel ? [ln(sel.geometry, { color: sel.night_score != null ? band(sel.night_score).color : '#8EA4B8' })] : []
    m.getSource('segments').setData({ type: 'FeatureCollection', features: segs })
    m.getSource('gaps').setData({ type: 'FeatureCollection', features: (sel?.dark_gaps || []).filter((g) => g.coords?.length > 1).map((g) => ln(g.coords, { len: g.length_m })) })
  }, [routes, selectedRouteId, ready])

  useEffect(() => { if (ready) map.current.getSource('trail').setData(trail?.length > 1 ? { type: 'FeatureCollection', features: [ln(trail, {})] } : EMPTY) }, [trail, ready])

  // POIs, lamps, heatmap
  useEffect(() => {
    if (!ready) return
    const m = map.current
    m.getSource('pois').setData(poiFeatures(pois, layers))
    const lampsOn = !layers || layers.lamps !== false
    m.getSource('lamps').setData(lampsOn && pois?.lamps ? { type: 'FeatureCollection', features: pois.lamps.map((l) => pt(l.lon, l.lat, {})) } : EMPTY)
    const heat = []
    if (heatmap && pois) {
      ;(pois.venues || []).forEach((v) => { if (v.open_now) heat.push(pt(v.lon, v.lat, { w: 1 })) })
      ;(pois.lamps || []).forEach((l) => heat.push(pt(l.lon, l.lat, { w: 0.35 })))
      ;(pois.assistance || []).forEach((a) => { if (a.open_now !== false) heat.push(pt(a.lon, a.lat, { w: 1.2 })) })
      ;(pois.transit || []).forEach((t) => heat.push(pt(t.lon, t.lat, { w: 0.5 })))
    }
    m.getSource('heat').setData({ type: 'FeatureCollection', features: heat })
  }, [pois, layers, heatmap, ready])

  // DOM markers
  useEffect(() => {
    if (!ready) return
    const set = (key, pos) => {
      const existing = markers.current[key]
      if (!pos) { existing?.remove(); delete markers.current[key]; return }
      if (existing) existing.setLngLat([pos.lon, pos.lat])
      else markers.current[key] = new maplibregl.Marker({ element: markerEl(key) }).setLngLat([pos.lon, pos.lat]).addTo(map.current)
    }
    set('origin', origin && !origin.isCurrent ? origin : null)
    set('destination', destination)
    set('user', userPos || (origin?.isCurrent ? origin : null))
  }, [origin, destination, userPos, ready])

  // fit to routes, or fly to a point
  useEffect(() => {
    if (!ready || !fitKey) return
    const m = map.current
    const lines = routes.map((r) => r.geometry).filter(Boolean)
    if (lines.length) m.fitBounds(boundsOf(lines), { padding: { top: 70, bottom: 70, left: 50, right: 50 }, duration: 700, maxZoom: 17 })
    else if (destination && origin) m.fitBounds(boundsOf([[[origin.lon, origin.lat], [destination.lon, destination.lat]]]), { padding: 80, duration: 600, maxZoom: 16 })
    else {
      const p = userPos || origin || destination
      if (p) m.flyTo({ center: [p.lon, p.lat], zoom: Math.max(m.getZoom(), 15), duration: 700 })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey, ready])

  return <div ref={box} className={`h-full w-full ${className}`} role="application" aria-label="Interactive safety map" />
}
