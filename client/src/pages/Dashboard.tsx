import { useEffect, useState } from 'react'
import { api } from '../api'
import { useAuth } from '../auth'
import RowEditor, { type Metric, type StatRow } from '../components/RowEditor'
import ColumnPicker, { pick } from '../components/ColumnPicker'
import ValueFilter from '../components/ValueFilter'
import { fmt, metricsFor, type Format } from '../metrics'

interface Campaign { id: string; name: string }

const iso = (d: Date) => d.toISOString().slice(0, 10)
const PAGE = 100
interface Column { key: string; label: string; format?: Format }
const DIMS: Column[] = [{ key: 'date', label: 'Date' }, { key: 'offer', label: 'Offer' }, { key: 'publisher', label: 'Publisher' }]
/** Metrics that can be corrected -> the stored field. */
const FIELD: Record<string, Metric> = { clicks: 'clicks', installs: 'installs', conversions: 'actions', cost: 'spend', revenue: 'revenue' }

export default function Dashboard() {
  const { me, can, setView } = useAuth()
  const editable = can('corrections')
  const defs = metricsFor(me)
  const cols = pick<Column>([...DIMS, ...defs], me?.views.daily, ['date', 'offer', 'publisher', 'clicks', 'installs', 'conversions', 'cost', 'revenue', 'spend'])
  const [from, setFrom] = useState(iso(new Date(Date.now() - 29 * 864e5)))
  const [to, setTo] = useState(iso(new Date()))
  const [campaignId, setCampaignId] = useState('')
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [rows, setRows] = useState<StatRow[]>([])
  const [total, setTotal] = useState(0)
  const [offset, setOffset] = useState(0)
  const [editing, setEditing] = useState<string | null>(null)
  const [version, setVersion] = useState(0) // bump to refetch after an edit
  const [where, setWhere] = useState('')
  const [error, setError] = useState('')

  useEffect(() => { api<Campaign[]>('/stats/campaigns').then(setCampaigns).catch(() => {}) }, [])
  useEffect(() => { setOffset(0) }, [from, to, campaignId, where])

  useEffect(() => {
    setError('')
    const base = { from, to, ...(campaignId ? { campaignId } : {}), ...(where ? { where } : {}) }
    api<{ total: number; rows: StatRow[] }>(`/stats/rows?${new URLSearchParams({ ...base, limit: String(PAGE), offset: String(offset) })}`)
      .then((r) => { setRows(r.rows); setTotal(r.total) })
      .catch((e) => setError(e.message))
  }, [from, to, campaignId, where, offset, version])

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
          <ColumnPicker options={[...DIMS, ...defs]} value={cols.map((c) => c.key)} onChange={(c) => setView('daily', c)} />
          <ValueFilter defs={defs} value={where} onChange={setWhere} />
        </div>
        {error && <p className="error">{error}</p>}
        <h3>Daily data {editable && <small>Click a row to correct its numbers. Edited values are marked •</small>}</h3>
        <div className="scroll">
          <table className="rows">
            <thead>
              <tr>{cols.map((c) => <th key={c.key} className={c.format ? 'num' : ''}>{c.label}</th>)}</tr>
            </thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={cols.length} className="hint">No data for these filters.</td></tr>}
              {rows.map((r) => (
                <tr key={r.id} className={`${editable ? 'clickable' : ''} ${editing === r.id ? 'selected' : ''}`}
                  onClick={editable ? () => setEditing(r.id) : undefined}>
                  {cols.map((c) => {
                    if (!c.format) return <td key={c.key}>{String(r[c.key])}</td>
                    const over = r.edit?.overridden.includes(FIELD[c.key])
                    return (
                      <td key={c.key} className={`num ${over ? 'over' : ''}`}
                        title={over ? `Edited. Fetched value: ${fmt(r.edit!.fetched[FIELD[c.key]], c.format)}` : undefined}>
                        {fmt(r[c.key], c.format)}{over && ' •'}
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

      {editingRow?.edit && (
        <RowEditor key={editingRow.id} row={editingRow} edit={editingRow.edit} onClose={() => setEditing(null)} onChanged={() => setVersion((v) => v + 1)} />
      )}
    </section>
  )
}
