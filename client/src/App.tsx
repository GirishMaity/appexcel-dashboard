import type { ReactNode } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Users from './pages/Users'
import Upload from './pages/Upload'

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
          <Link to="/">Dashboard</Link>
          {me?.role === 'SUPERVISOR' && <Link to="/upload">Upload</Link>}
          {me?.role === 'SUPERVISOR' && <Link to="/users">Users</Link>}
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
          <Route path="/" element={<Protected><Shell><Dashboard /></Shell></Protected>} />
          <Route path="/users" element={<Protected supervisorOnly><Shell><Users /></Shell></Protected>} />
          <Route path="/upload" element={<Protected supervisorOnly><Shell><Upload /></Shell></Protected>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
