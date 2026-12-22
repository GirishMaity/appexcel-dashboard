import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { readAppsflyerFile, type AppsflyerFile } from '../appsflyerFile'
import type { Offer } from './Offers'
import AppsflyerSync from '../components/AppsflyerSync'

interface Picked { file: File; data?: AppsflyerFile; error?: string; result?: Result; importError?: string }
interface Result { rows: number; skipped: number; from: string; to: string; publishers: number; events: Record<string, number> }

/** Import AppsFlyer raw installs / in-app events reports into an offer. */
export default function AppsflyerImport() {
  const [offers, setOffers] = useState<Offer[]>([])
  const [offerId, setOfferId] = useState('')
  const [picked, setPicked] = useState<Picked[]>([])
  const [reading, setReading] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => { api<Offer[]>('/admin/campaigns').then(setOffers) }, [])
  const offer = offers.find((o) => o.id === offerId)

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return setPicked([])
    setReading(true)
    const out: Picked[] = []
    for (const file of Array.from(files)) {
      try { out.push({ file, data: await readAppsflyerFile(file) }) } catch (e) { out.push({ file, error: (e as Error).message }) }
    }
    setPicked(out)
    setReading(false)
    // Pick the offer whose app matches, if there is exactly one.
    const app = out.find((p) => p.data?.appIds.length === 1)?.data?.appIds[0]
    const matches = offers.filter((o) => o.afAppId === app)
    if (!offerId && matches.length === 1) setOfferId(matches[0].id)
  }

  const mismatch = (p: Picked) =>
    !!(offer?.afAppId && p.data && p.data.appIds.length === 1 && p.data.appIds[0] !== offer.afAppId)

  const runImport = async () => {
    setBusy(true)
    const next = [...picked]
    for (let i = 0; i < next.length; i++) {
      const p = next[i]
      if (!p.data || p.result) continue
      try {
        const result = await api<Result>('/appsflyer/import', {
          method: 'POST',
          body: JSON.stringify({ fileName: p.file.name, campaignId: offerId, rows: p.data.rows }),
        })
        next[i] = { ...p, result, importError: undefined }
      } catch (e) { next[i] = { ...p, importError: (e as Error).message } }
      setPicked([...next])
    }
    setBusy(false)
    api<Offer[]>('/admin/campaigns').then(setOffers) // first import fills in the offer's app ID
  }

  const ready = offerId && picked.some((p) => p.data && !p.result) && !picked.some(mismatch)

  return (
    <section className="upload">
      <h2>AppsFlyer data</h2>
      <div className="filters">
        <label>Offer
          <select value={offerId} onChange={(e) => setOfferId(e.target.value)}>
            <option value="">Choose…</option>
            {offers.map((o) => <option key={o.id} value={o.id}>{o.client.name} — {o.name}{o.afAppId ? ` (${o.afAppId})` : ''}</option>)}
          </select>
        </label>
      </div>
      <p className="hint">No offer yet? <Link to="/offers">Add one on the Offers page</Link>, including its payout event and rates.</p>

      <AppsflyerSync offerId={offerId} hasAppId={!!offer?.afAppId} onSynced={() => {}} />

      <h3>Or upload report files</h3>
      <p className="hint">Raw installs and in-app events reports (CSV) from AppsFlyer. Only event time, event name, media source,
        site ID and app ID are read; device data such as IPs and customer IDs stays on this computer. Re-importing a date range
        replaces it, so overlapping files are safe.</p>
      <div className="filters">
        <label>Reports (CSV, several allowed)
          <input type="file" accept=".csv" multiple onChange={(e) => onFiles(e.target.files)} />
        </label>
        <button className="primary" disabled={!ready || busy || reading} onClick={runImport}>{busy ? 'Importing…' : 'Import'}</button>
      </div>
      {reading && <p className="hint">Reading files…</p>}

      {picked.length > 0 && (
        <table>
          <thead><tr><th>File</th><th>Type</th><th>App</th><th>Dates</th><th className="num">Rows</th><th>Status</th></tr></thead>
          <tbody>
            {picked.map((p) => (
              <tr key={p.file.name}>
                <td>{p.file.name}</td>
                {p.data ? <>
                  <td>{p.data.kind}{p.data.kind !== 'installs' && ` (${p.data.eventNames} events)`}</td>
                  <td>{p.data.appIds.join(', ') || '—'}</td>
                  <td>{p.data.from} → {p.data.to}</td>
                  <td className="num">{p.data.rows.length.toLocaleString()}</td>
                </> : <td colSpan={4} />}
                <td>
                  {p.error && <span className="error">{p.error}</span>}
                  {mismatch(p) && <span className="error">Offer is set to app {offer!.afAppId}</span>}
                  {p.importError && <span className="error">{p.importError}</span>}
                  {p.result && <>Imported · {p.result.publishers} publishers{p.result.skipped > 0 && ` · ${p.result.skipped} rows skipped`}</>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {picked.some((p) => p.result) && (
        <div className="result">
          <h3>Counts imported</h3>
          <table>
            <thead><tr><th>Event</th><th className="num">Count</th></tr></thead>
            <tbody>
              {Object.entries(picked.reduce<Record<string, number>>((acc, p) => {
                for (const [k, v] of Object.entries(p.result?.events ?? {})) acc[k] = (acc[k] ?? 0) + v
                return acc
              }, {})).sort((a, b) => b[1] - a[1]).map(([k, v]) => (
                <tr key={k}><td>{k}{k === offer?.payoutEvent && ' (payout event)'}</td><td className="num">{v.toLocaleString()}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
