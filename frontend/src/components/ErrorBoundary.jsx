import { Component } from 'react'

/** Shows the real error instead of a blank screen. */
export default class ErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { error: null } }
  static getDerivedStateFromError(error) { return { error } }
  componentDidCatch(error, info) { console.error('SAFEWAY crashed:', error, info?.componentStack) }
  render() {
    if (!this.state.error) return this.props.children
    const reset = () => { try { localStorage.clear() } catch { /* ignore */ } window.location.href = '/' }
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, background: '#101820', color: '#fff', fontFamily: 'Inter, system-ui, sans-serif' }}>
        <div style={{ maxWidth: 520 }}>
          <h1 style={{ fontSize: 22, fontWeight: 800 }}>Something went wrong on this screen</h1>
          <p style={{ color: '#B0BEC5', margin: '8px 0 14px' }}>The error below explains what failed. Copy it if you need help.</p>
          <pre style={{ whiteSpace: 'pre-wrap', background: '#1B2835', border: '1px solid #334659', borderRadius: 12, padding: 12, fontSize: 12, color: '#FF8A80' }}>{String(this.state.error?.message || this.state.error)}</pre>
          <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
            <button onClick={() => window.location.reload()} style={{ padding: '10px 16px', borderRadius: 12, background: '#20C997', color: '#06231a', fontWeight: 700, border: 0 }}>Reload</button>
            <button onClick={reset} style={{ padding: '10px 16px', borderRadius: 12, background: '#243444', color: '#fff', fontWeight: 600, border: 0 }}>Log out &amp; reset</button>
          </div>
        </div>
      </div>
    )
  }
}
