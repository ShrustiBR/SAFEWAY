import { useCallback, useState } from 'react'
import { api, qs } from '../services/api'

const ERRORS = {
  1: 'Location permission was denied. Enable it in your browser settings, or enter your start point manually.',
  2: 'Your position is unavailable (GPS/network). Try again outdoors or enter the start point manually.',
  3: 'Getting your location timed out. Try again or enter the start point manually.',
}

/** One-shot "Use my current location" with reverse geocoding. Never falls back to a fake location. */
export function useGeolocation() {
  const [state, setState] = useState({ status: 'idle', position: null, error: null })

  const locate = useCallback(() => new Promise((resolve) => {
    if (!('geolocation' in navigator)) {
      const error = 'This browser does not support location services. Enter your start point manually.'
      setState({ status: 'error', position: null, error })
      resolve(null)
      return
    }
    setState((s) => ({ ...s, status: 'locating', error: null }))
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude: lat, longitude: lon, accuracy } = pos.coords
        let label = `${lat.toFixed(5)}, ${lon.toFixed(5)}`
        try {
          const r = await api.get(`/api/geo/reverse?${qs({ lat, lon })}`)
          if (r?.label) label = r.label
        } catch { /* keep coordinates as label */ }
        const position = { lat, lon, accuracy, label, isCurrent: true, at: Date.now() }
        setState({ status: 'ok', position, error: null })
        resolve(position)
      },
      (err) => {
        setState({ status: 'error', position: null, error: ERRORS[err.code] || err.message })
        resolve(null)
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 20000 },
    )
  }), [])

  return { ...state, locate }
}
