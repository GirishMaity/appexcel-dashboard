import { useEffect, useState } from 'react'
import { api } from '../api'
import type { Access } from '../access'
import { useAuth } from '../auth'

interface User {
  id: string; email: string; name: string; active: boolean; clientId: string | null
  role: Pick<Access, 'id' | 'name' | 'side' | 'isAdmin' | 'allOffers'>
  campaigns: { campaignId: string }[]
}
interface Option { id: string; name: string }
interface Offer extends Option { clientId: string; client: { name: string } }
interface Draft { name: string; email: string; password: string; roleId: string; clientId: string; campaignIds: string[] }

const blank: Draft = { name: '', email: '', password: '', roleId: '', clientId: '', campaignIds: [] }

/** Admin: add people, and choose their role and offers. */
export default function Users() {
  const { me } = useAuth()
  const [users, setUsers] = useState<User[]>([])
  const [roles, setRoles] = useState<Access[]>([])
  const [clients, setClients] = useState<Option[]>([])
  const [offers, setOffers] = useState<Offer[]>([])
  const [editing, setEditing] = useState<string | null>(null) // user id, or "new"
  const [draft, setDraft] = useState<Draft>(blank)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = () => api<User[]>('/users').then(setUsers).catch((e) => setError(e.message))
  useEffect(() => {
    load()
    const fail = (e: Error) => setError(e.message)
    api<Access[]>('/roles').then(setRoles).catch(fail)
    api<Option[]>('/admin/clients').then(setClients).catch(fail)
    api<Offer[]>('/admin/campaigns').then(setOffers).catch(fail)
  }, [])

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
  const edit = (u: User) => { setError(''); setEditing(u.id); setDraft({ name: u.name, email: u.email, password: '', roleId: u.role.id, clientId: u.clientId ?? '', campaignIds: u.campaigns.map((c) => c.campaignId) }) }
  const role = roles.find((r) => r.id === draft.roleId)
  const isClient = role?.side === 'CLIENT'
  const choices = offers.filter((o) => !isClient || o.clientId === draft.clientId)
  const chosen = draft.campaignIds.filter((id) => choices.some((o) => o.id === id))

  const save = async () => {
    setBusy(true); setError('')
    try {
      const body = { name: draft.name, roleId: draft.roleId, clientId: isClient ? draft.clientId : null, campaignIds: chosen, ...(draft.password ? { password: draft.password } : {}) }
      await (editing === 'new'
        ? api('/users', { method: 'POST', body: JSON.stringify({ ...body, email: draft.email }) })
        : api(`/users/${editing}`, { method: 'PATCH', body: JSON.stringify(body) }))
      setEditing(null); await load()
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const toggle = async (u: User) => {
    setError('')
    try { await api(`/users/${u.id}`, { method: 'PATCH', body: JSON.stringify({ active: !u.active }) }); await load() } catch (e) { setError((e as Error).message) }
  }
  const sees = (u: User) => (u.role.allOffers || u.role.isAdmin ? 'All offers' : u.campaigns.length ? `${u.campaigns.length} offer${u.campaigns.length > 1 ? 's' : ''}` : 'No offers yet')

  return (
    <section>
      <div className="panel-head">
        <h2>Users</h2>
        <button className="primary" onClick={() => { setError(''); setEditing('new'); setDraft(blank) }}>Add user</button>
      </div>
      {error && !editing && <p className="error" role="alert">{error}</p>}
      <div className="panel scroll">
        <table>
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Client</th><th>Can see</th><th>Status</th><th /></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.name}{u.id === me?.id && <small className="role">you</small>}</td><td>{u.email}</td><td>{u.role.name}</td>
                <td>{clients.find((c) => c.id === u.clientId)?.name ?? '—'}</td>
                <td>{sees(u)}</td>
                <td>{u.active ? 'Active' : 'Deactivated'}</td>
                <td><span className="inline"><button onClick={() => edit(u)}>Edit</button><button onClick={() => toggle(u)}>{u.active ? 'Deactivate' : 'Activate'}</button></span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && (
        <form className="panel role-form" onSubmit={(e) => { e.preventDefault(); save() }} autoComplete="off">
          <h3>{editing === 'new' ? 'Add a user' : `Edit ${draft.email}`}</h3>
          <div className="filters">
            <label>Name<input value={draft.name} onChange={(e) => set({ name: e.target.value })} required /></label>
            {editing === 'new' && <label>Email<input type="email" value={draft.email} onChange={(e) => set({ email: e.target.value })} required /></label>}
            <label>{editing === 'new' ? 'First password' : 'New password'}
              <input type="password" autoComplete="new-password" minLength={10} value={draft.password} onChange={(e) => set({ password: e.target.value })}
                required={editing === 'new'} placeholder={editing === 'new' ? 'at least 10 characters' : 'leave blank to keep'} />
            </label>
            <label>Role
              <select value={draft.roleId} onChange={(e) => set({ roleId: e.target.value })} required>
                <option value="">Choose…</option>
                {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
            {isClient && (
              <label>Client
                <select value={draft.clientId} onChange={(e) => set({ clientId: e.target.value, campaignIds: [] })} required>
                  <option value="">Choose…</option>
                  {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
            )}
          </div>
          {role?.allOffers && <p className="hint">{role.name} sees every offer.</p>}
          {role && !role.allOffers && (!isClient || draft.clientId) && (
            <fieldset><legend>Offers they can see <small className="hint">{chosen.length ? `${chosen.length} chosen` : 'none chosen: their screens will be empty'}</small></legend>
              {choices.map((o) => (
                <label key={o.id} className="chip"><input type="checkbox" checked={chosen.includes(o.id)}
                  onChange={() => set({ campaignIds: chosen.includes(o.id) ? chosen.filter((x) => x !== o.id) : [...chosen, o.id] })} />{isClient ? o.name : `${o.client.name} — ${o.name}`}</label>
              ))}
              {choices.length === 0 && <span className="hint">This client has no offers yet.</span>}
            </fieldset>
          )}
          {error && <p className="error" role="alert">{error}</p>}
          <div className="inline">
            <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save user'}</button>
            <button type="button" onClick={() => { setEditing(null); setError('') }}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  )
}
