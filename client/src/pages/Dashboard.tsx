import { useEffect, useState } from 'react'
import { api } from '../api'

interface Summary {
  clicks: number; installs: number; actions: number; spend: number; revenue: number
  cpi: number | null; cpa: number | null; roas: number | null
}
interface Campaign { id: string; name: string }

const iso = (d: Date) => d.toISOString().slice(0, 10)
const money = (n: number | null) => (n == null ? '—' : n.toLocaleString(undefined, { maximumFractionDigits: 2 }))

export default function Dashboard() {
  const [from, setFrom] = useState(iso(new Date(Date.now() - 29 * 864e5)))
  const [to, setTo] = useState(iso(new Date()))
  const [campaignId, setCampaignId] = useState('')
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [summary, setSummary] = useState<Summary | null>(null)
  const [error, setError] = useState('')

  useEffect(() => { api<Campaign[]>('/stats/campaigns').then(setCampaigns).catch(() => {}) }, [])

  useEffect(() => {
    const q = new URLSearchParams({ from, to, ...(campaignId ? { campaignId } : {}) })
    api<Summary>(`/stats/summary?${q}`).then(setSummary).catch((e) => setError(e.message))
  }, [from, to, campaignId])

  const tiles: [string, string][] = summary
    ? [
        ['Spend', money(summary.spend)], ['Revenue', money(summary.revenue)],
        ['Clicks', summary.clicks.toLocaleString()], ['Installs', summary.installs.toLocaleString()],
        ['CPI', money(summary.cpi)], ['CPA', money(summary.cpa)],
        ['ROAS', summary.roas == null ? '—' : `${(summary.roas * 100).toFixed(0)}%`],
      ]
    : []

  return (
    <section>
      <div className="filters">
        <label>From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <label>Campaign
          <select value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
            <option value="">All campaigns</option>
            {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="tiles">
        {tiles.map(([label, value]) => (
          <div className="tile" key={label}><span>{label}</span><strong>{value}</strong></div>
        ))}
      </div>
    </section>
  )
}
