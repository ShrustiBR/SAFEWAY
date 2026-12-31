import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { api, tokenStore } from '../services/api'

const AuthCtx = createContext(null)
export const useAuth = () => useContext(AuthCtx)

const THEME_KEY = 'safeway_theme'
function applyTheme(t) {
  const root = document.documentElement
  root.classList.remove('dark', 'light')
  root.classList.add(t)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'light' ? '#F2F5F8' : '#101820')
  try { localStorage.setItem(THEME_KEY, t) } catch { /* ignore */ }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [prefs, setPrefs] = useState(null)
  const [loading, setLoading] = useState(true)
  const [theme, setThemeState] = useState(() => { try { return localStorage.getItem(THEME_KEY) || 'dark' } catch { return 'dark' } })

  useEffect(() => { applyTheme(theme) }, [theme])

  const loadSession = useCallback(async () => {
    if (!tokenStore.get()) { setLoading(false); return }
    try {
      const [me, p] = await Promise.all([api.get('/api/auth/me'), api.get('/api/preferences')])
      if (!me || typeof me.id !== 'number' || !me.email) throw new Error('invalid session')
      setUser(me); setPrefs(p)
      if (p?.theme) setThemeState(p.theme)
    } catch {
      tokenStore.set(null); setUser(null)
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { loadSession() }, [loadSession])
  useEffect(() => {
    const onUnauth = () => { tokenStore.set(null); setUser(null); setPrefs(null) }
    window.addEventListener('safeway:unauthorized', onUnauth)
    return () => window.removeEventListener('safeway:unauthorized', onUnauth)
  }, [])

  const finish = async (res) => {
    const { access_token, user: u } = res || {}
    if (!access_token || !u?.id) throw new Error('Unexpected response from the server. Is the backend running on port 8000?')
    tokenStore.set(access_token)
    setUser(u)
    try { setPrefs(await api.get('/api/preferences')) } catch { /* non-fatal */ }
    return u
  }
  const login = (email, password) => api.post('/api/auth/login', { email, password }).then(finish)
  const register = (data) => api.post('/api/auth/register', data).then(finish)
  const logout = () => { tokenStore.set(null); setUser(null); setPrefs(null) }

  const savePrefs = async (patch) => {
    const next = await api.put('/api/preferences', { ...prefs, ...patch })
    setPrefs(next)
    return next
  }
  const setTheme = (t) => {
    setThemeState(t)
    if (user && prefs) savePrefs({ theme: t }).catch(() => {})
  }

  return (
    <AuthCtx.Provider value={{ user, setUser, prefs, savePrefs, loading, login, register, logout, theme, setTheme }}>
      {children}
    </AuthCtx.Provider>
  )
}
