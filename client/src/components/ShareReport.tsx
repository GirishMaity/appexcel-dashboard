import { useEffect, useState } from 'react'
import { api } from '../api'
import type { Access } from '../access'
import Popover from './Popover'

/** Admin: choose which roles can open a saved report. */
export default function ShareReport({ reportId, value, onChange }: { reportId: string; value: string[]; onChange: (roleIds: string[]) => void }) {
  const [roles, setRoles] = useState<Access[]>([])
  const [error, setError] = useState('')
  useEffect(() => { api<Access[]>('/roles').then(setRoles).catch((e) => setError(e.message)) }, [])

  const toggle = async (id: string) => {
    setError('')
    const roleIds = value.includes(id) ? value.filter((v) => v !== id) : [...value, id]
    try {
      onChange((await api<{ sharedWith: string[] }>(`/reports/${reportId}/share`, { method: 'PUT', body: JSON.stringify({ roleIds }) })).sharedWith)
    } catch (e) { setError((e as Error).message) }
  }

  return (
    <Popover label={<>Share{value.length > 0 && <small> {value.length}</small>}</>} title="Share this report" active={value.length > 0}>
      <strong>Who can open this report</strong>
      <ul className="picker">
        {roles.map((r) => <li key={r.id}><label><input type="checkbox" checked={value.includes(r.id)} onChange={() => toggle(r.id)} />{r.name}</label></li>)}
      </ul>
      {error && <p className="error">{error}</p>}
      <p className="hint">Each person sees only the offers and metrics their role allows.</p>
    </Popover>
  )
}
