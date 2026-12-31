import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { api } from '../services/api'
import { haversine, locateOnRoute } from '../safety/geo'
import { localIso } from '../safety/format'
import { useAuth } from './useAuth'

const JourneyCtx = createContext(null)
export const useJourney = () => useContext(JourneyCtx)

const CHECKIN_RESPONSE_S = 60
const DEVIATION_M = { walking: 50, driving: 110 }

export function JourneyProvider({ children }) {
  const { user, prefs } = useAuth()
  // route planning state shared by Navigate, Map, AI assistant
  const [plan, setPlan] = useState(null)
  const [selectedRouteId, setSelectedRouteId] = useState(null)
  const [nearby, setNearby] = useState([])
  const [rerouteRequest, setRerouteRequest] = useState(null)

  // live journey state
  const [journey, setJourney] = useState(null)
  const [steps, setSteps] = useState([])
  const [live, setLive] = useState({ position: null, offRoute: null, remaining: null, eta: null, stepIndex: 0, error: null })
  const [checkin, setCheckin] = useState({ open: false, deadline: null, nextAt: null, escalated: null })
  const [deviation, setDeviation] = useState({ open: false, snoozeUntil: 0 })
  const [arrival, setArrival] = useState({ open: false, dismissedUntil: 0 })
  const [lastIncident, setLastIncident] = useState(null)

  const watchId = useRef(null)
  const lastPost = useRef(0)
  const offCount = useRef(0)
  const jRef = useRef(null)
  jRef.current = journey
  const stepIdxRef = useRef([])
  useEffect(() => {
    // route-vertex index of each manoeuvre, used to find the current instruction
    stepIdxRef.current = journey ? steps.map((s) => (s.location ? locateOnRoute(s.location, journey.geometry).index : 0)) : []
  }, [steps, journey])

  // ---------- SOS (also used by Emergency page) ----------
  const triggerSOS = useCallback(async ({ trigger = 'sos', contactIds = null, message, position } = {}) => {
    let pos = position || live.position
    if (!pos && 'geolocation' in navigator) {
      pos = await new Promise((res) => navigator.geolocation.getCurrentPosition(
        (p) => res({ lat: p.coords.latitude, lon: p.coords.longitude }), () => res(null), { enableHighAccuracy: true, timeout: 8000 }))
    }
    const result = await api.post('/api/emergency/sos', {
      lat: pos?.lat ?? null, lon: pos?.lon ?? null, contact_ids: contactIds, message: message || null,
      journey_id: jRef.current?.id ?? null, trigger,
    })
    setLastIncident(result)
    return result
  }, [live.position])

  // ---------- tracking ----------
  const stopWatch = () => {
    if (watchId.current != null) navigator.geolocation.clearWatch(watchId.current)
    watchId.current = null
  }

  const onPosition = useCallback((pos) => {
    const j = jRef.current
    if (!j) return
    const p = { lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy, heading: pos.coords.heading }
    const { offRoute, remaining, index } = locateOnRoute([p.lon, p.lat], j.geometry)
    const avgSpeed = j.distance_m / Math.max(j.duration_s, 1)
    const etaDate = remaining != null ? new Date(Date.now() + (remaining / avgSpeed) * 1000) : null
    const toDest = haversine([p.lon, p.lat], [j.dest_lon, j.dest_lat])

    let si = 0
    stepIdxRef.current.forEach((routeIdx, i) => { if (routeIdx <= index) si = i })
    setLive({ position: p, offRoute, remaining, eta: etaDate, stepIndex: Math.min(si + 1, Math.max(stepIdxRef.current.length - 1, 0)), toDest, error: null })

    // deviation detection (needs 2 consecutive confident fixes)
    const thr = DEVIATION_M[j.mode] || 60
    if (offRoute > thr && (p.accuracy ?? 999) <= Math.max(80, thr)) offCount.current += 1
    else offCount.current = 0
    if (offCount.current >= 2) {
      setDeviation((d) => (d.open || Date.now() < d.snoozeUntil ? d : { ...d, open: true }))
    }
    // arrival
    if (toDest < 40 || (remaining != null && remaining < 30)) {
      setArrival((a) => (a.open || Date.now() < a.dismissedUntil ? a : { ...a, open: true }))
    }
    // throttle server updates (10 s)
    if (Date.now() - lastPost.current > 10000) {
      lastPost.current = Date.now()
      api.post(`/api/journeys/${j.id}/location`, {
        lat: p.lat, lon: p.lon, accuracy_m: p.accuracy, remaining_m: remaining, eta: etaDate ? localIso(etaDate) : null,
      }).catch(() => {})
    }
  }, [])

  const startWatch = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setLive((l) => ({ ...l, error: 'Location services are not available in this browser; live tracking is off.' }))
      return
    }
    stopWatch()
    watchId.current = navigator.geolocation.watchPosition(onPosition, (err) => {
      setLive((l) => ({ ...l, error: err.code === 1 ? 'Location permission denied – live tracking, deviation alerts and sharing need it.' : 'Waiting for a GPS fix…' }))
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 })
  }, [onPosition])

  const resetJourneyState = () => {
    stopWatch()
    setJourney(null); setSteps([])
    setLive({ position: null, offRoute: null, remaining: null, eta: null, stepIndex: 0, error: null })
    setCheckin({ open: false, deadline: null, nextAt: null, escalated: null })
    setDeviation({ open: false, snoozeUntil: 0 }); setArrival({ open: false, dismissedUntil: 0 })
    offCount.current = 0
  }

  // resume an active journey after reload / login
  useEffect(() => {
    if (!user) { resetJourneyState(); return }
    api.get('/api/journeys/active').then((r) => {
      if (r?.journey) {
        setJourney(r.journey); setSteps(r.steps || [])
        if (r.journey.checkin_interval_min) setCheckin((c) => ({ ...c, nextAt: Date.now() + r.journey.checkin_interval_min * 60000 }))
      }
    }).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id])

  useEffect(() => {
    if (journey?.status === 'active') startWatch()
    return stopWatch
  }, [journey?.id, journey?.status, startWatch])

  const startJourney = async (routeId, { checkinInterval = 0, share = false, contactIds = [] } = {}) => {
    const r = await api.post('/api/journeys', { route_id: routeId, checkin_interval_min: checkinInterval, share_with_contacts: share, contact_ids: contactIds })
    setJourney(r.journey); setSteps(r.steps || [])
    setCheckin({ open: false, deadline: null, nextAt: checkinInterval ? Date.now() + checkinInterval * 60000 : null, escalated: null })
    return r
  }
  const completeJourney = async () => {
    if (!journey) return null
    const r = await api.post(`/api/journeys/${journey.id}/complete`)
    resetJourneyState()
    return r
  }
  const cancelJourney = async () => {
    if (!journey) return
    await api.post(`/api/journeys/${journey.id}/cancel`)
    resetJourneyState()
  }
  const shareJourney = async (contactIds = []) => {
    const r = await api.post(`/api/journeys/${journey.id}/share`, { contact_ids: contactIds })
    setJourney((j) => ({ ...j, sharing_active: true, share_url: r.share_url }))
    return r
  }
  const stopSharing = async () => {
    await api.del(`/api/journeys/${journey.id}/share`)
    setJourney((j) => ({ ...j, sharing_active: false, share_url: null }))
  }
  const setCheckinInterval = (min) => {
    setJourney((j) => ({ ...j, checkin_interval_min: min }))
    setCheckin((c) => ({ ...c, nextAt: min ? Date.now() + min * 60000 : null }))
  }

  // ---------- automatic check-ins ----------
  useEffect(() => {
    if (!journey || !journey.checkin_interval_min) return undefined
    const t = setInterval(async () => {
      const now = Date.now()
      setCheckin((c) => {
        if (!c.open && c.nextAt && now >= c.nextAt) {
          try { navigator.vibrate?.([300, 150, 300]) } catch { /* ignore */ }
          return { ...c, open: true, deadline: now + CHECKIN_RESPONSE_S * 1000 }
        }
        return c
      })
    }, 3000)
    return () => clearInterval(t)
  }, [journey])

  // missed check-in handling: re-prompt, then escalate per user settings
  useEffect(() => {
    if (!checkin.open || !checkin.deadline || !journey) return undefined
    const ms = Math.max(0, checkin.deadline - Date.now())
    const t = setTimeout(async () => {
      try {
        const r = await api.post(`/api/journeys/${journey.id}/checkin`, { kind: 'missed' })
        if (r.escalate) {
          let res = null
          try { res = await triggerSOS({ trigger: 'checkin_escalation' }) } catch (e) { res = { error: e.message } }
          setCheckin((c) => ({ ...c, open: false, deadline: null, escalated: res, nextAt: Date.now() + journey.checkin_interval_min * 60000 }))
        } else {
          try { navigator.vibrate?.([500, 200, 500]) } catch { /* ignore */ }
          setCheckin((c) => ({ ...c, deadline: Date.now() + CHECKIN_RESPONSE_S * 1000, missed: r.missed_checkins }))
        }
      } catch { /* offline: keep prompting */ }
    }, ms)
    return () => clearTimeout(t)
  }, [checkin.open, checkin.deadline, journey, triggerSOS])

  const confirmCheckin = async () => {
    setCheckin((c) => ({ ...c, open: false, deadline: null, missed: 0, nextAt: Date.now() + (journey?.checkin_interval_min || 10) * 60000 }))
    if (journey) api.post(`/api/journeys/${journey.id}/checkin`, { kind: 'confirmed' }).catch(() => {})
  }
  const requestCheckinNow = () => setCheckin((c) => ({ ...c, open: true, deadline: Date.now() + CHECKIN_RESPONSE_S * 1000 }))

  // ---------- deviation responses ----------
  const answerDeviation = async (kind) => {
    setDeviation({ open: false, snoozeUntil: Date.now() + 5 * 60000 })
    offCount.current = 0
    if (journey) api.post(`/api/journeys/${journey.id}/checkin`, { kind }).catch(() => {})
  }
  const requestReroute = () => {
    if (!journey) return
    setRerouteRequest({
      origin: live.position ? { lat: live.position.lat, lon: live.position.lon, label: 'My current location', isCurrent: true } : null,
      destination: { lat: journey.dest_lat, lon: journey.dest_lon, label: journey.dest_label || 'Destination' },
      mode: journey.mode, at: Date.now(),
    })
  }

  const value = {
    plan, setPlan, selectedRouteId, setSelectedRouteId, nearby, setNearby, rerouteRequest, setRerouteRequest,
    journey, steps, live, startJourney, completeJourney, cancelJourney, shareJourney, stopSharing, setCheckinInterval,
    checkin, setCheckin, confirmCheckin, requestCheckinNow, deviation, answerDeviation, requestReroute,
    arrival, dismissArrival: () => setArrival({ open: false, dismissedUntil: Date.now() + 3 * 60000 }),
    triggerSOS, lastIncident, setLastIncident, prefs,
  }
  return <JourneyCtx.Provider value={value}>{children}</JourneyCtx.Provider>
}
