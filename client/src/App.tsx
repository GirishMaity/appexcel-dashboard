import type { ReactNode } from 'react'
import { BrowserRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Overview from './pages/Overview'
import Reports from './pages/Reports'
import Publishers from './pages/Publishers'
import Funnel from './pages/Funnel'
import Users from './pages/Users'
import Upload from './pages/Upload'
import Offers from './pages/Offers'
import AppsflyerImport from './pages/AppsflyerImport'

function Protected({ children, supervisorOnly }: { children: ReactNode; supervisorOnly?: boolean }) {
  const { me, loading } = useAuth()
  if (loading) return null
  if (!me) return <Navigate to="/login" replace />
  if (supervisorOnly && me.role !== 'SUPERVISOR') return <Navigate to="/" replace />
  return <>{children}</>
}

function Shell({ children }: { children: ReactNode }) {
  const { me, logout } = useAuth()
  return (
    <div className="shell">
      <header>
        <nav>
          <NavLink to="/" end>Overview</NavLink>
          <NavLink to="/reports">Reports</NavLink>
          <NavLink to="/publishers">Publishers</NavLink>
          <NavLink to="/funnel">Funnel</NavLink>
          <NavLink to="/daily">Daily data</NavLink>
          {me?.role === 'SUPERVISOR' && <span className="sep" />}
          {me?.role === 'SUPERVISOR' && <NavLink to="/offers">Offers</NavLink>}
          {me?.role === 'SUPERVISOR' && <NavLink to="/appsflyer">AppsFlyer</NavLink>}
          {me?.role === 'SUPERVISOR' && <NavLink to="/upload">Upload</NavLink>}
          {me?.role === 'SUPERVISOR' && <NavLink to="/users">Users</NavLink>}
        </nav>
        <span>{me?.name} · <button onClick={logout}>Sign out</button></span>
      </header>
      <main>{children}</main>
    </div>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/" element={<Protected><Shell><Overview /></Shell></Protected>} />
          <Route path="/reports" element={<Protected><Shell><Reports /></Shell></Protected>} />
          <Route path="/publishers" element={<Protected><Shell><Publishers /></Shell></Protected>} />
          <Route path="/funnel" element={<Protected><Shell><Funnel /></Shell></Protected>} />
          <Route path="/daily" element={<Protected><Shell><Dashboard /></Shell></Protected>} />
          <Route path="/users" element={<Protected supervisorOnly><Shell><Users /></Shell></Protected>} />
          <Route path="/offers" element={<Protected supervisorOnly><Shell><Offers /></Shell></Protected>} />
          <Route path="/appsflyer" element={<Protected supervisorOnly><Shell><AppsflyerImport /></Shell></Protected>} />
          <Route path="/upload" element={<Protected supervisorOnly><Shell><Upload /></Shell></Protected>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
