import { useEffect, useState } from 'react'
import { api } from '../api'
import { useAuth } from '../auth'
import RowEditor, { METRICS, LABEL, type Metric, type StatRow } from '../components/RowEditor'

interface Campaign { id: string; name: string }

const iso = (d: Date) => d.toISOString().slice(0, 10)
const money = (n: number | null) => (n == null ? '—' : n.toLocaleString(undefined, { maximumFractionDigits: 2 }))
const PAGE = 100

export default function Dashboard() {
  const { me } = useAuth()
  const supervisor = me?.role === 'SUPERVISOR'
  const [from, setFrom] = useState(iso(new Date(Date.now() - 29 * 864e5)))
  const [to, setTo] = useState(iso(new Date()))
  const [campaignId, setCampaignId] = useState('')
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [rows, setRows] = useState<StatRow[]>([])
  const [total, setTotal] = useState(0)
  const [offset, setOffset] = useState(0)
  const [editing, setEditing] = useState<string | null>(null)
  const [version, setVersion] = useState(0) // bump to refetch after an edit
  const [error, setError] = useState('')

  useEffect(() => { api<Campaign[]>('/stats/campaigns').then(setCampaigns).catch(() => {}) }, [])
  useEffect(() => { setOffset(0) }, [from, to, campaignId])

  useEffect(() => {
    setError('')
    const base = { from, to, ...(campaignId ? { campaignId } : {}) }
    api<{ total: number; rows: StatRow[] }>(`/stats/rows?${new URLSearchParams({ ...base, limit: String(PAGE), offset: String(offset) })}`)
      .then((r) => { setRows(r.rows); setTotal(r.total) })
      .catch((e) => setError(e.message))
  }, [from, to, campaignId, offset, version])

  // Clients get one money column: their spend (Appexcel's revenue). Supervisors see cost and revenue.
  const cols: Metric[] = supervisor ? [...METRICS] : ['clicks', 'installs', 'actions', 'spend']
  const label = (m: Metric) => (supervisor ? LABEL[m] : m === 'spend' ? 'Spend' : LABEL[m])

  const editingRow = rows.find((r) => r.id === editing) ?? null

  return (
    <section className={editingRow ? 'with-editor' : ''}>
      <div>
        <div className="filters">
          <label>From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          <label>Offer
            <select value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
              <option value="">All offers</option>
              {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        </div>
        {error && <p className="error">{error}</p>}
        <h3>Daily data {supervisor && <small>Click a row to correct its numbers. Edited values are marked •</small>}</h3>
        <div className="scroll">
          <table className="rows">
            <thead>
              <tr><th>Date</th><th>Offer</th><th>Publisher</th>
                {cols.map((m) => <th key={m} className="num">{label(m)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={8} className="hint">No data for these filters.</td></tr>}
              {rows.map((r) => (
                <tr key={r.id} className={`${supervisor ? 'clickable' : ''} ${editing === r.id ? 'selected' : ''}`}
                  onClick={supervisor ? () => setEditing(r.id) : undefined}>
                  <td>{r.date}</td><td>{r.campaign}</td><td>{r.source}</td>
                  {cols.map((m) => {
                    const over = r.overridden?.includes(m)
                    return (
                      <td key={m} className={`num ${over ? 'over' : ''}`}
                        title={over ? `Edited. Fetched value: ${money(r.fetched![m])}` : undefined}>
                        {money(r[m] ?? null)}{over && ' •'}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {total > PAGE && (
          <div className="pager">
            <button disabled={offset === 0} onClick={() => setOffset(offset - PAGE)}>Previous</button>
            <span>{offset + 1}–{Math.min(offset + PAGE, total)} of {total}</span>
            <button disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>Next</button>
          </div>
        )}
      </div>

      {supervisor && editingRow && (
        <RowEditor key={editingRow.id} row={editingRow} onClose={() => setEditing(null)} onChanged={() => setVersion((v) => v + 1)} />
      )}
    </section>
  )
}
