import { useEffect, useState } from 'react'
import { api } from '../api'

interface User { id: string; email: string; name: string; role: string; active: boolean }

export default function Users() {
  const [users, setUsers] = useState<User[]>([])
  const load = () => api<User[]>('/users').then(setUsers)
  useEffect(() => { load() }, [])

  const toggle = async (u: User) => {
    await api(`/users/${u.id}`, { method: 'PATCH', body: JSON.stringify({ active: !u.active }) })
    load()
  }

  return (
    <section>
      <h2>Users</h2>
      <table>
        <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th /></tr></thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id}>
              <td>{u.name}</td><td>{u.email}</td><td>{u.role}</td>
              <td>{u.active ? 'Active' : 'Deactivated'}</td>
              <td>{u.role === 'CLIENT' && <button onClick={() => toggle(u)}>{u.active ? 'Deactivate' : 'Activate'}</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
