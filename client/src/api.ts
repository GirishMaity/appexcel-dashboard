import type { Access } from './access'

export interface Me {
  id: string; name: string; email: string; access: Access
  /** Chosen columns per screen, in order. */
  views: Record<string, string[]>
}

/** Large uploads are compressed: Cloud Run refuses requests over 32 MB. */
async function gzip(body: string) {
  return new Response(new Blob([body]).stream().pipeThrough(new CompressionStream('gzip'))).blob()
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const big = typeof init?.body === 'string' && init.body.length > 1_000_000
  const res = await fetch(`/api${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(big ? { 'Content-Encoding': 'gzip' } : {}) },
    ...init,
    ...(big ? { body: await gzip(init!.body as string) } : {}),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(typeof body.error === 'string' ? body.error : 'Request failed')
  return body as T
}
