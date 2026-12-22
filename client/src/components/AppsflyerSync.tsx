import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'

interface Status { tokenConfigured: boolean; schedule: { hourUtc: number; days: number } | null }
interface Run {
  id: string; offer?: string; report: string; trigger: string; ok: boolean | null; rows: number | null
  error: string | null; from?: string; to?: string; startedAt: string
}
interface ReportResult { report: string; ok: boolean; rows?: number; error?: string }

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)

/** Pull an offer's installs and events from the AppsFlyer API, plus recent sync history. */
export default function AppsflyerSync({ offerId, hasAppId, onSynced }: { offerId: string; hasAppId: boolean; onSynced: () => void }) {
  const [status, setStatus] = useState<Status | null>(null)
  const [runs, setRuns] = useState<Run[]>([])
  const [from, setFrom] = useState(day(-7))
  const [to, setTo] = useState(day(-1))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [results, setResults] = useState<ReportResult[]>([])

  const loadRuns = useCallback(() => {
    api<Run[]>(`/appsflyer/runs${offerId ? `?campaignId=${offerId}` : ''}`).then(setRuns)
  }, [offerId])
  useEffect(() => { api<Status>('/appsflyer/status').then(setStatus) }, [])
  useEffect(() => { loadRuns(); setResults([]) }, [loadRuns])

  const sync = async () => {
    setBusy(true); setError(''); setResults([])
    try {
      setResults(await api<ReportResult[]>('/appsflyer/sync', { method: 'POST', body: JSON.stringify({ campaignId: offerId, from, to }) }))
      onSynced()
    } catch (e) { setError((e as Error).message) } finally { setBusy(false); loadRuns() }
  }

  return (
    <div className="result">
      <h3>Pull from the AppsFlyer API</h3>
      {status && !status.tokenConfigured && <p className="error">No API token: add APPSFLYER_API_TOKEN to server/.env and restart the server.</p>}
      {status?.tokenConfigured && (
        <p className="hint">
          {status.schedule
            ? <>Every offer with an app ID syncs automatically each day after {status.schedule.hourUtc}:00 UTC (last {status.schedule.days} complete days). </>
            : <>The daily sync is turned off. </>}
          AppsFlyer allows 24 installs and 12 events pulls per app per day, and keeps 90 days of raw data.
        </p>
      )}
      <div className="filters">
        <label>From<input type="date" value={from} min={day(-90)} max={to} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>To<input type="date" value={to} min={from} max={day(0)} onChange={(e) => setTo(e.target.value)} /></label>
        <button className="primary" disabled={!offerId || !hasAppId || !status?.tokenConfigured || busy} onClick={sync}>
          {busy ? 'Pulling…' : 'Sync now'}
        </button>
      </div>
      {offerId && !hasAppId && <p className="hint">Set this offer's AppsFlyer app ID on the Offers page first (or upload a CSV, which fills it in).</p>}
      {error && <p className="error">{error}</p>}
      {results.map((r) => (
        <p key={r.report} className={r.ok ? 'hint' : 'error'}>{r.report}: {r.ok ? `${r.rows?.toLocaleString()} rows imported` : r.error}</p>
      ))}

      {runs.length > 0 && (
        <table>
          <thead><tr><th>Started</th><th>Offer</th><th>Report</th><th>Dates</th><th>By</th><th className="num">Rows</th><th>Result</th></tr></thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.id}>
                <td>{new Date(r.startedAt).toLocaleString()}</td>
                <td>{r.offer}</td>
                <td>{r.report}</td>
                <td>{r.from} → {r.to}</td>
                <td>{r.trigger}</td>
                <td className="num">{r.rows?.toLocaleString() ?? ''}</td>
                <td>{r.ok === null ? 'Running…' : r.ok ? 'OK' : <span className="error">{r.error}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
