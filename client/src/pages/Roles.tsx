import { useEffect, useState } from 'react'
import { api } from '../api'
import { PAGES, TOOLS, type Access, type Side } from '../access'
import { METRICS } from '../metrics'

type Role = Access & { users: number }
type Draft = Pick<Access, 'name' | 'side' | 'allOffers' | 'permissions' | 'metrics'>

const blank: Draft = { name: '', side: 'CLIENT', allOffers: false, permissions: PAGES.map((p) => p.key), metrics: METRICS.CLIENT.map((m) => m.key) }
const SECRET = ['cost', 'profit', 'margin']
const names = (list: { key: string; label: string }[], keys: string[]) => list.filter((x) => keys.includes(x.key)).map((x) => x.label)

/** Admin: what each role may see and do. The server checks every rule again. */
export default function Roles() {
  const [roles, setRoles] = useState<Role[]>([])
  const [editing, setEditing] = useState<string | null>(null) // role id, or "new"
  const [draft, setDraft] = useState<Draft>(blank)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = () => api<Role[]>('/roles').then(setRoles).catch((e) => setError(e.message))
  useEffect(() => { load() }, [])

  const start = (id: string, from: Draft) => { setError(''); setEditing(id); setDraft({ name: from.name, side: from.side, allOffers: from.allOffers, permissions: from.permissions, metrics: from.metrics }) }
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
  const toggle = (list: string[], k: string) => (list.includes(k) ? list.filter((x) => x !== k) : [...list, k])

  const setSide = (side: Side) => set({ side, allOffers: false, permissions: draft.permissions.filter((p) => PAGES.some((x) => x.key === p)), metrics: METRICS[side].map((m) => m.key).filter((k) => !SECRET.includes(k)) })
  /** With revenue visible, any one of cost, profit and margin gives away the others, so they switch together. */
  const toggleMetric = (k: string) => {
    const on = !draft.metrics.includes(k)
    let next = toggle(draft.metrics, k)
    if (next.includes('revenue') && (SECRET.includes(k) || k === 'revenue')) {
      const show = k === 'revenue' ? SECRET.some((s) => next.includes(s)) : on
      next = [...next.filter((m) => !SECRET.includes(m)), ...(show ? SECRET : [])]
    }
    set({ metrics: next })
  }

  const save = async () => {
    setBusy(true); setError('')
    try {
      await (editing === 'new'
        ? api('/roles', { method: 'POST', body: JSON.stringify(draft) })
        : api(`/roles/${editing}`, { method: 'PUT', body: JSON.stringify({ name: draft.name, allOffers: draft.allOffers, permissions: draft.permissions, metrics: draft.metrics }) }))
      setEditing(null); await load()
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const remove = async (r: Role) => {
    if (!window.confirm(`Delete the role "${r.name}"?`)) return
    setError('')
    try { await api(`/roles/${r.id}`, { method: 'DELETE' }); setEditing(null); await load() } catch (e) { setError((e as Error).message) }
  }

  const internal = draft.side === 'INTERNAL'
  const role = roles.find((r) => r.id === editing)
  const check = (k: string, label: string, checked: boolean, onChange: () => void, disabled = false, hint?: string) => (
    <label key={k} className="chip" title={hint}><input type="checkbox" checked={checked} disabled={disabled} onChange={onChange} />{label}</label>
  )

  return (
    <section>
      <div className="panel-head">
        <h2>Roles</h2>
        <button className="primary" onClick={() => start('new', blank)}>Add role</button>
      </div>
      {error && !editing && <p className="error">{error}</p>}
      <div className="panel scroll">
        <table>
          <thead><tr><th>Role</th><th>For</th><th>Offers</th><th>Screens</th><th>Tools</th><th>Hidden metrics</th><th className="num">Users</th><th /></tr></thead>
          <tbody>
            {roles.map((r) => (
              <tr key={r.id}>
                <td><strong>{r.name}</strong></td>
                <td>{r.side === 'INTERNAL' ? 'Appexcel' : 'Client'}</td>
                <td>{r.allOffers ? 'All' : 'Assigned'}</td>
                <td>{r.permissions.filter((p) => PAGES.some((x) => x.key === p)).length === PAGES.length ? 'All' : names(PAGES, r.permissions).join(', ')}</td>
                <td>{[...names(TOOLS, r.permissions), ...(r.isAdmin ? ['Users and roles'] : [])].join(', ') || 'View only'}</td>
                <td>{METRICS[r.side].filter((m) => !r.metrics.includes(m.key)).map((m) => m.label).join(', ') || 'None'}</td>
                <td className="num">{r.users}</td>
                <td>{!r.isAdmin && <button onClick={() => start(r.id, r)}>Edit</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && (
        <form className="panel role-form" onSubmit={(e) => { e.preventDefault(); save() }}>
          <h3>{editing === 'new' ? 'Add a role' : `Edit ${role?.name ?? 'role'}`}{!!role?.users && <small>changes apply to {role.users} user{role.users > 1 ? 's' : ''} at once</small>}</h3>
          <div className="filters">
            <label>Name<input value={draft.name} onChange={(e) => set({ name: e.target.value })} required maxLength={60} /></label>
            <label>For
              <select value={draft.side} disabled={editing !== 'new'} onChange={(e) => setSide(e.target.value as Side)}>
                <option value="CLIENT">Client users</option>
                <option value="INTERNAL">Appexcel staff</option>
              </select>
            </label>
            {internal && (
              <label>Offers
                <select value={draft.allOffers ? 'all' : 'assigned'} onChange={(e) => set({ allOffers: e.target.value === 'all', ...(e.target.value === 'all' ? {} : { permissions: draft.permissions.filter((p) => PAGES.some((x) => x.key === p)) }) })}>
                  <option value="assigned">Assigned to the user</option>
                  <option value="all">All offers</option>
                </select>
              </label>
            )}
          </div>
          <fieldset><legend>Screens and reports</legend>
            {PAGES.map((p) => check(p.key, p.label, draft.permissions.includes(p.key), () => set({ permissions: toggle(draft.permissions, p.key) })))}
          </fieldset>
          {internal && (
            <fieldset><legend>Tools that change data {!draft.allOffers && <small className="hint">need access to all offers</small>}</legend>
              {TOOLS.map((t) => check(t.key, t.label, draft.permissions.includes(t.key), () => set({ permissions: toggle(draft.permissions, t.key) }), !draft.allOffers))}
            </fieldset>
          )}
          <fieldset><legend>Metrics <small className="hint">{internal ? 'cost, profit and margin switch together while revenue is ticked, because each gives away the others' : 'client roles never see cost, profit or margin'}</small></legend>
            {METRICS[draft.side].map((m) => check(m.key, m.label, draft.metrics.includes(m.key), () => toggleMetric(m.key), false, m.hint))}
          </fieldset>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="inline">
            <button className="primary" disabled={busy || !draft.name.trim()}>{busy ? 'Saving…' : 'Save role'}</button>
            <button type="button" onClick={() => { setEditing(null); setError('') }}>Cancel</button>
            {role && <button type="button" disabled={role.users > 0} title={role.users ? 'Move its users to another role first' : undefined} onClick={() => remove(role)}>Delete role</button>}
          </div>
        </form>
      )}
    </section>
  )
}
