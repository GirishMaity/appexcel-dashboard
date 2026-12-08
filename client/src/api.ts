export type Role = 'SUPERVISOR' | 'CLIENT'
export interface Me { id: string; name: string; email: string; role: Role }

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...init,
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(typeof body.error === 'string' ? body.error : 'Request failed')
  return body as T
}
