import { useEffect, useState } from 'react'
import { api } from '../api'

export const METRICS = ['clicks', 'installs', 'actions', 'spend', 'revenue'] as const
export type Metric = (typeof METRICS)[number]

/** One daily row: metrics the role may see, plus what the edit panel needs for roles that make corrections. */
export interface StatRow {
  id: string; date: string; offer: string; publisher: string
  edit?: { values: Record<Metric, number>; fetched: Record<Metric, number>; overridden: Metric[] }
  [metric: string]: unknown
}

interface HistoryEntry {
  id: string; field: Metric; oldValue: number | null; newValue: number | null
  note: string | null; at: string; by: string
}

export const LABEL: Record<Metric, string> = { clicks: 'Clicks', installs: 'Installs', actions: 'Conversions', spend: 'Cost', revenue: 'Revenue' }
const fmt = (n: number | null) => (n == null ? 'fetched value' : n.toLocaleString(undefined, { maximumFractionDigits: 2 }))

/** Panel for correcting one day/campaign/source row. */
export default function RowEditor({ row, edit, onClose, onChanged }: { row: StatRow; edit: NonNullable<StatRow['edit']>; onClose: () => void; onChanged: () => void }) {
  const [draft, setDraft] = useState<Record<Metric, string>>(() => Object.fromEntries(METRICS.map((m) => [m, String(edit.values[m])])) as Record<Metric, string>)
  const [note, setNote] = useState('')
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const loadHistory = () => api<HistoryEntry[]>(`/overrides/${row.id}/history`).then(setHistory).catch(() => {})
  useEffect(() => { loadHistory() }, [row.id])

  const changed = METRICS.filter((m) => draft[m].trim() !== '' && Number(draft[m]) !== edit.values[m])

  const save = async () => {
    setBusy(true); setError('')
    try {
      for (const m of changed) {
        await api(`/overrides/${row.id}/${m}`, { method: 'PUT', body: JSON.stringify({ value: Number(draft[m]), note: note || undefined }) })
      }
      setNote(''); onChanged(); loadHistory()
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  const revert = async (m: Metric) => {
    setBusy(true); setError('')
    try {
      await api(`/overrides/${row.id}/${m}`, { method: 'DELETE', body: JSON.stringify({ note: note || undefined }) })
      setDraft((d) => ({ ...d, [m]: String(edit.fetched[m]) }))
      onChanged(); loadHistory()
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <aside className="editor">
      <header>
        <div><strong>{row.offer}</strong><span>{row.publisher} · {row.date}</span></div>
        <button onClick={onClose} aria-label="Close">×</button>
      </header>
      <table>
        <thead><tr><th /><th>Fetched</th><th>Shown to client</th><th /></tr></thead>
        <tbody>
          {METRICS.map((m) => {
            const isOver = edit.overridden.includes(m)
            return (
              <tr key={m} className={isOver ? 'over' : ''}>
                <td>{LABEL[m]}</td>
                <td className="num">{fmt(edit.fetched[m])}</td>
                <td><input type="number" min="0" step={m === 'spend' || m === 'revenue' ? '0.01' : '1'} value={draft[m]}
                  onChange={(e) => setDraft((d) => ({ ...d, [m]: e.target.value }))} /></td>
                <td>{isOver && <button disabled={busy} onClick={() => revert(m)} title="Show the fetched value again">Revert</button>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <label>Note (why it changed)<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Network credited 40 fraud installs" /></label>
      {error && <p className="error">{error}</p>}
      <button className="primary" disabled={busy || changed.length === 0} onClick={save}>
        {busy ? 'Saving…' : changed.length ? `Save ${changed.length} change${changed.length > 1 ? 's' : ''}` : 'No changes'}
      </button>

      <h4>History</h4>
      {history.length === 0 ? <p className="hint">No edits yet.</p> : (
        <ul className="history">
          {history.map((h) => (
            <li key={h.id}>
              <span>{new Date(h.at).toLocaleString()} · {h.by}</span>
              {LABEL[h.field]}: {fmt(h.oldValue)} → {h.newValue == null ? 'reverted to fetched' : fmt(h.newValue)}
              {h.note && <em> — {h.note}</em>}
            </li>
          ))}
        </ul>
      )}
    </aside>
  )
}
