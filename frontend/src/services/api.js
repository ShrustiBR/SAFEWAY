// Thin fetch wrapper: JSON, bearer token, readable errors.
const BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '')
export const API_BASE = BASE
const TOKEN_KEY = 'safeway_token'

export const tokenStore = {
  get() { try { return localStorage.getItem(TOKEN_KEY) } catch { return null } },
  set(t) { try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY) } catch { /* storage unavailable */ } },
}

export class ApiError extends Error {
  constructor(message, status, data) { super(message); this.status = status; this.data = data }
}

function describe(data, status) {
  if (!data) return `Request failed (${status})`
  if (typeof data.detail === 'string') return data.detail
  if (Array.isArray(data.detail)) {
    return data.detail.map((d) => {
      const field = Array.isArray(d.loc) ? d.loc.filter((x) => x !== 'body').join('.') : ''
      return `${field ? field + ': ' : ''}${(d.msg || '').replace(/^Value error, /, '')}`
    }).join('; ')
  }
  return `Request failed (${status})`
}

export async function request(path, { method = 'GET', body, form, raw, signal } = {}) {
  const headers = {}
  const token = tokenStore.get()
  if (token) headers.Authorization = `Bearer ${token}`
  let payload
  if (form) payload = form
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body) }
  let res
  try {
    res = await fetch(`${BASE}${path}`, { method, headers, body: payload, signal })
  } catch (e) {
    if (e.name === 'AbortError') throw e
    throw new ApiError('Cannot reach the SAFEWAY backend. Make sure it is running (python run.py) on port 8000.', 0)
  }
  if (raw) {
    if (!res.ok) throw new ApiError(`Request failed (${res.status})`, res.status)
    return res
  }
  if (res.status === 413) throw new ApiError('File too large. Keep photos and recordings under 4 MB.', 413)
  let data = null
  const text = await res.text()
  const looksHtml = /^\s*<(!doctype|html)/i.test(text)
  if (looksHtml) {
    throw new ApiError('The SAFEWAY backend is not reachable (got a web page instead of API data). Start it with "python run.py" and open the app at http://localhost:5173.', res.status || 0)
  }
  try { data = text ? JSON.parse(text) : null } catch { data = { detail: text.slice(0, 300) } }
  if (!res.ok) {
    if (res.status === 401 && token) window.dispatchEvent(new Event('safeway:unauthorized'))
    if ([502, 503, 504].includes(res.status) && !data?.detail) throw new ApiError('The SAFEWAY backend is not running or not reachable on port 8000. Start it with "python run.py".', res.status)
    throw new ApiError(describe(data, res.status), res.status, data)
  }
  return data
}

export const api = {
  get: (p, o) => request(p, o),
  post: (p, body, o) => request(p, { ...o, method: 'POST', body }),
  put: (p, body) => request(p, { method: 'PUT', body }),
  patch: (p, body) => request(p, { method: 'PATCH', body }),
  del: (p) => request(p, { method: 'DELETE' }),
  form: (p, form, method = 'POST') => request(p, { method, form }),
  blob: async (p) => (await request(p, { raw: true })).blob(),
}

export const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString()

let mapConfig
export const getMapConfig = () => (mapConfig ||= request('/api/maps/config').catch(() => ({ google_tiles: false })))
