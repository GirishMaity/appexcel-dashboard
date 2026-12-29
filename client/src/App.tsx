import type { ReactNode } from 'react'
import { BrowserRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth'
import { PAGES, TOOLS } from './access'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Overview from './pages/Overview'
import Reports from './pages/Reports'
import Publishers from './pages/Publishers'
import Funnel from './pages/Funnel'
import Users from './pages/Users'
import Roles from './pages/Roles'
import Upload from './pages/Upload'
import Offers from './pages/Offers'
import AppsflyerImport from './pages/AppsflyerImport'

/** Shows a screen only if the role includes it; otherwise goes to the first one it does include. */
function Protected({ children, needs }: { children: ReactNode; needs: string }) {
  const { me, loading, can } = useAuth()
  if (loading) return null
  if (!me) return <Navigate to="/login" replace />
  if (needs === 'admin' ? !me.access.isAdmin : !can(needs)) {
    const home = PAGES.find((p) => can(p.key))
    return home ? <Navigate to={home.path} replace /> : <p className="hint">Your role has no screens yet. Ask an admin.</p>
  }
  return <Shell>{children}</Shell>
}

function Shell({ children }: { children: ReactNode }) {
  const { me, logout, can } = useAuth()
  const tools = TOOLS.filter((t) => t.path && can(t.key))
  return (
    <div className="shell">
      <header>
        <nav>
          {PAGES.filter((p) => can(p.key)).map((p) => <NavLink key={p.key} to={p.path} end={p.path === '/'}>{p.label}</NavLink>)}
          {tools.length > 0 && <span className="sep" />}
          {tools.map((t) => <NavLink key={t.key} to={t.path}>{{ offers: 'Offers', appsflyer: 'AppsFlyer', upload: 'Upload' }[t.key]}</NavLink>)}
          {me?.access.isAdmin && <><span className="sep" /><NavLink to="/users">Users</NavLink><NavLink to="/roles">Roles</NavLink></>}
        </nav>
        <span>{me?.name} <small className="role">{me?.access.name}</small> <button onClick={logout}>Sign out</button></span>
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
          <Route path="/" element={<Protected needs="overview"><Overview /></Protected>} />
          <Route path="/reports" element={<Protected needs="reports"><Reports /></Protected>} />
          <Route path="/publishers" element={<Protected needs="publishers"><Publishers /></Protected>} />
          <Route path="/funnel" element={<Protected needs="funnel"><Funnel /></Protected>} />
          <Route path="/daily" element={<Protected needs="daily"><Dashboard /></Protected>} />
          <Route path="/users" element={<Protected needs="admin"><Users /></Protected>} />
          <Route path="/roles" element={<Protected needs="admin"><Roles /></Protected>} />
          <Route path="/offers" element={<Protected needs="offers"><Offers /></Protected>} />
          <Route path="/appsflyer" element={<Protected needs="appsflyer"><AppsflyerImport /></Protected>} />
          <Route path="/upload" element={<Protected needs="upload"><Upload /></Protected>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
