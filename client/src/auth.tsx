import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { api, type Me } from './api'

interface AuthState {
  me: Me | null
  loading: boolean
  login: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  /** True if the role includes this screen or tool. */
  can: (permission: string) => boolean
  setView: (screen: string, columns: string[]) => void
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api<Me>('/auth/me').then(setMe).catch(() => setMe(null)).finally(() => setLoading(false))
    // Pick up role changes an admin made while this tab was in the background.
    const refresh = () => { api<Me>('/auth/me').then((m) => setMe((cur) => cur && m)).catch(() => {}) }
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])

  const can = (p: string) => !!me?.access.permissions.includes(p)
  const setView = (screen: string, columns: string[]) => {
    setMe((m) => m && { ...m, views: { ...m.views, [screen]: columns } })
    api(`/auth/me/views/${screen}`, { method: 'PUT', body: JSON.stringify({ columns }) }).catch(() => {}) // the choice still applies until reload
  }
  const login = async (email: string, password: string) => {
    setMe(await api<Me>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }))
  }
  const logout = async () => {
    await api('/auth/logout', { method: 'POST' })
    setMe(null)
  }

  return <AuthContext.Provider value={{ me, loading, login, logout, can, setView }}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth outside AuthProvider')
  return ctx
}
