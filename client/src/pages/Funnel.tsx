import { useEffect, useState } from 'react'
import { api } from '../api'
import { fmt, RANGES } from '../metrics'
import { useFilterOptions } from './Overview'

interface EventCount { eventName: string; count: number }

/** Installs and in-app events for an offer, as share of installs. */
export default function Funnel() {
  const { offers } = useFilterOptions()
  const [range, setRange] = useState('last30')
  const [campaignId, setCampaignId] = useState('')
  const [events, setEvents] = useState<EventCount[]>([])
  const [hover, setHover] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [from, to] = RANGES[range].get()
  const offer = offers.find((o) => o.id === campaignId)

  useEffect(() => { if (!campaignId && offers.length) setCampaignId(offers[0].id) }, [offers])
  useEffect(() => {
    if (!campaignId) return
    setError('')
    api<EventCount[]>(`/stats/events?${new URLSearchParams({ from, to, campaignId })}`).then(setEvents).catch((e) => setError(e.message))
  }, [from, to, campaignId])

  const installs = events.find((e) => e.eventName === 'install')?.count ?? 0
  const max = Math.max(1, ...events.map((e) => e.count))

  return (
    <section>
      <div className="filters">
        <label>Offer
          <select value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
            {offers.map((o) => <option key={o.id} value={o.id}>{o.advertiser} — {o.name}</option>)}
          </select>
        </label>
        <label>Date range
          <select value={range} onChange={(e) => setRange(e.target.value)}>
            {Object.entries(RANGES).filter(([k]) => k !== 'custom').map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}
          </select>
        </label>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="panel">
        <h3>Event funnel <small>{from} → {to} · events counted on the day they happen · % of installs</small></h3>
        {events.length === 0 ? <p className="hint">No AppsFlyer events for this offer and range.</p> : (
          <table className="funnel">
            <tbody>
              {events.map((e) => (
                <tr key={e.eventName} className={hover === e.eventName ? 'hover' : ''}
                  onPointerEnter={() => setHover(e.eventName)} onPointerLeave={() => setHover(null)}>
                  <td className="name">{e.eventName}{e.eventName === offer?.payoutEvent && <em> payout event</em>}</td>
                  <td className="bar"><span style={{ width: `${(e.count / max) * 100}%` }} /></td>
                  <td className="num">{fmt(e.count, 'int')}</td>
                  <td className="num">{installs ? fmt(e.count / installs, 'pct') : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}
