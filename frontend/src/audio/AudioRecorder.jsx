import { useEffect, useRef, useState } from 'react'
import { CloudUpload, Mic, Pause, Play, Square, Trash2, Link2 } from 'lucide-react'
import { api } from '../services/api'
import { Alert, Spinner, useToast } from '../components/ui'

const pickMime = () => {
  if (typeof MediaRecorder === 'undefined') return null
  return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((t) => MediaRecorder.isTypeSupported?.(t)) || ''
}
const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/**
 * User-activated audio recording (MediaRecorder). Never starts on its own.
 * Recording stops if the browser closes, the tab is discarded or the device sleeps.
 */
export default function AudioRecorder({ incidentId, compact = false, onSaved }) {
  const supported = typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'
  const [state, setState] = useState('idle') // idle | requesting | recording | paused | stopped
  const [error, setError] = useState(null)
  const [elapsed, setElapsed] = useState(0)
  const [blob, setBlob] = useState(null)
  const [url, setUrl] = useState(null)
  const [saving, setSaving] = useState(false)
  const [savedId, setSavedId] = useState(null)
  const rec = useRef(null)
  const chunks = useRef([])
  const timer = useRef(null)
  const stream = useRef(null)
  const toast = useToast()

  useEffect(() => () => { clearInterval(timer.current); stream.current?.getTracks().forEach((t) => t.stop()) }, [])
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

  const startTimer = () => { clearInterval(timer.current); timer.current = setInterval(() => setElapsed((e) => e + 1), 1000) }

  const start = async () => {
    setError(null); setState('requesting')
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    } catch (e) {
      setState('idle')
      setError(e.name === 'NotAllowedError' ? 'Microphone permission was denied. Allow it in browser settings to record.' : `Microphone unavailable: ${e.message}`)
      return
    }
    const mime = pickMime()
    const r = new MediaRecorder(stream.current, { ...(mime && { mimeType: mime }), audioBitsPerSecond: 32000 })
    chunks.current = []
    r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data)
    r.onstop = () => {
      const b = new Blob(chunks.current, { type: (r.mimeType || 'audio/webm').split(';')[0] })
      setBlob(b); setUrl(URL.createObjectURL(b)); setState('stopped')
      stream.current?.getTracks().forEach((t) => t.stop())
    }
    r.start(1000)
    rec.current = r
    setElapsed(0); setBlob(null); setSavedId(null); setUrl(null)
    setState('recording'); startTimer()
  }
  const pause = () => { rec.current?.pause(); clearInterval(timer.current); setState('paused') }
  const resume = () => { rec.current?.resume(); startTimer(); setState('recording') }
  const stop = () => { clearInterval(timer.current); rec.current?.stop() }
  const discard = () => { setBlob(null); setUrl(null); setElapsed(0); setState('idle'); setSavedId(null) }

  const upload = async (attach = false) => {
    if (!blob) return
    setSaving(true)
    try {
      const fd = new FormData()
      const ext = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm'
      fd.append('file', blob, `recording.${ext}`)
      fd.append('duration_s', String(elapsed))
      if (attach && incidentId) fd.append('incident_id', String(incidentId))
      fd.append('label', attach && incidentId ? `Emergency incident #${incidentId}` : 'Personal recording')
      const r = await api.form('/api/audio', fd)
      setSavedId(r.id)
      toast(attach && incidentId ? 'Recording saved and attached to the emergency incident.' : 'Recording saved to your secure account storage.', 'success')
      onSaved?.(r)
    } catch (e) { toast(e.message, 'error') } finally { setSaving(false) }
  }

  if (!supported) return <Alert kind="warning">Audio recording is not supported in this browser.</Alert>
  const live = state === 'recording' || state === 'paused'

  return (
    <div className="space-y-3">
      {live && (
        <div className="flex items-center gap-2 rounded-xl border border-danger/60 bg-danger/10 px-3 py-2" role="status">
          <span className={`h-3 w-3 rounded-full bg-danger ${state === 'recording' ? 'animate-pulse' : ''}`} />
          <span className="font-bold text-danger">{state === 'recording' ? 'RECORDING' : 'PAUSED'}</span>
          <span className="ml-auto font-mono font-semibold">{fmt(elapsed)}</span>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {(state === 'idle' || state === 'requesting') && (
          <button className="btn-danger" onClick={start} disabled={state === 'requesting'}>
            {state === 'requesting' ? <Spinner className="h-4 w-4" /> : <Mic className="h-4 w-4" />} Start recording
          </button>
        )}
        {state === 'recording' && rec.current?.pause && <button className="btn-ghost" onClick={pause}><Pause className="h-4 w-4" />Pause</button>}
        {state === 'paused' && <button className="btn-ghost" onClick={resume}><Play className="h-4 w-4" />Resume</button>}
        {live && <button className="btn-ghost" onClick={stop}><Square className="h-4 w-4" />Stop</button>}
      </div>
      {state === 'stopped' && url && (
        <div className="space-y-2">
          <audio controls src={url} className="w-full" />
          <div className="flex flex-wrap gap-2">
            {!savedId && <button className="btn-primary" disabled={saving} onClick={() => upload(false)}>{saving ? <Spinner className="h-4 w-4" /> : <CloudUpload className="h-4 w-4" />}Save to account</button>}
            {!savedId && incidentId && <button className="btn-info" disabled={saving} onClick={() => upload(true)}><Link2 className="h-4 w-4" />Attach to incident</button>}
            <button className="btn-ghost" onClick={discard}><Trash2 className="h-4 w-4" />{savedId ? 'New recording' : 'Delete'}</button>
          </div>
        </div>
      )}
      {error && <Alert kind="error">{error}</Alert>}
      {!compact && (
        <p className="text-xs text-muted">Recording starts only when you press the button and shows a red indicator. It may stop if you close the browser,
          lock the device or the system suspends the page. Saved files are only accessible from your account.</p>
      )}
    </div>
  )
}
