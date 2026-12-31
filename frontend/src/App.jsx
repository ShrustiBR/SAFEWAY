import { Navigate as Redirect, Route, Routes, useLocation } from 'react-router-dom'
import { Spinner } from './components/ui'
import { useAuth } from './hooks/useAuth'
import AppLayout from './layouts/AppLayout'
import Landing from './pages/Landing'
import { ForgotPassword, Login, Register, ResetPassword } from './pages/Auth'
import Dashboard from './pages/Dashboard'
import Navigate from './pages/Navigate'
import SafetyMap from './pages/SafetyMap'
import Journey from './pages/Journey'
import Emergency from './pages/Emergency'
import Reports from './pages/Reports'
import Assistance from './pages/Assistance'
import { AssistantPage, ContactsPage, NotFound, Settings, Track } from './pages/Misc'

function RequireAuth({ children }) {
  const { user, loading } = useAuth()
  const loc = useLocation()
  if (loading) return <div className="h-full grid place-items-center"><Spinner className="h-8 w-8 text-accent" /></div>
  if (!user) return <Redirect to="/login" replace state={{ from: loc.pathname }} />
  return children
}

function GuestOnly({ children }) {
  const { user, loading } = useAuth()
  if (loading) return null
  return user ? <Redirect to="/app" replace /> : children
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<GuestOnly><Login /></GuestOnly>} />
      <Route path="/register" element={<GuestOnly><Register /></GuestOnly>} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/track/:token" element={<Track />} />
      <Route path="/app" element={<RequireAuth><AppLayout /></RequireAuth>}>
        <Route index element={<Dashboard />} />
        <Route path="navigate" element={<Navigate />} />
        <Route path="map" element={<SafetyMap />} />
        <Route path="journey" element={<Journey />} />
        <Route path="emergency" element={<Emergency />} />
        <Route path="contacts" element={<ContactsPage />} />
        <Route path="reports" element={<Reports />} />
        <Route path="assistance" element={<Assistance />} />
        <Route path="assistant" element={<AssistantPage />} />
        <Route path="settings" element={<Settings />} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  )
}
