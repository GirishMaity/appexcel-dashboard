import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../auth'
import TrendChart from '../components/TrendChart'
import ColumnPicker, { pick } from '../components/ColumnPicker'
import { daysAgo, fmt, iso, metricsFor, moneyKey, type Totals } from '../metrics'

export interface OfferOption { id: string; name: string; clientId: string; advertiser: string; payoutEvent: string }
interface Report { rows: (Totals & Record<string, string>)[]; totals: Totals; truncated: boolean }

const shift = (d: string, n: number) => iso(new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000))

/** Periods compared on the home screen (data arrives once a day, so "today" would be empty). */
function periods(): { label: string; cur: [string, string]; prev: [string, string]; vs: string }[] {
  const y = daysAgo(1)
  const now = new Date()
  const monthStart = iso(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)))
  const elapsed = Math.round((Date.parse(`${y}T00:00:00Z`) - Date.parse(`${monthStart}T00:00:00Z`)) / 86_400_000)
  const prevStart = iso(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)))
  return [
    { label: 'Yesterday', cur: [y, y], prev: [shift(y, -1), shift(y, -1)], vs: 'vs day before' },
    { label: 'Last 7 days', cur: [daysAgo(7), y], prev: [daysAgo(14), daysAgo(8)], vs: 'vs previous 7 days' },
    { label: 'Month to date', cur: [monthStart, y < monthStart ? monthStart : y], prev: [prevStart, shift(prevStart, Math.max(0, elapsed))], vs: 'vs same days last month' },
  ]
}

/** Every period label from..to, so periods without data show as gaps. */
function periodLabels(interval: 'date' | 'week' | 'month', from: string, to: string): string[] {
  const out: string[] = []
  const d = new Date(`${from}T00:00:00Z`)
  const end = new Date(`${to}T00:00:00Z`)
  if (interval === 'week') d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)) // Monday, like date_trunc('week')
  if (interval === 'month') d.setUTCDate(1)
  while (d <= end) {
    out.push(interval === 'month' ? iso(d).slice(0, 7) : iso(d))
    if (interval === 'date') d.setUTCDate(d.getUTCDate() + 1)
    else if (interval === 'week') d.setUTCDate(d.getUTCDate() + 7)
    else d.setUTCMonth(d.getUTCMonth() + 1)
  }
  return out
}

const INTERVALS = { date: { label: 'Daily', days: 30 }, week: { label: 'Weekly', days: 7 * 12 }, month: { label: 'Monthly', days: 365 } } as const
type Interval = keyof typeof INTERVALS

export function useFilterOptions() {
  const [offers, setOffers] = useState<OfferOption[]>([])
  useEffect(() => { api<OfferOption[]>('/stats/campaigns').then(setOffers).catch(() => {}) }, [])
  const advertisers = useMemo(() => [...new Map(offers.map((o) => [o.clientId, { id: o.clientId, name: o.advertiser }])).values()], [offers])
  return { offers, advertisers }
}

export function report(q: Record<string, string>) {
  return api<Report>(`/stats/report?${new URLSearchParams(Object.fromEntries(Object.entries(q).filter(([, v]) => v)))}`)
}

function Change({ cur, prev }: { cur: number | null; prev: number | null }) {
  if (cur == null || prev == null || prev === 0) return <span className="change">—</span>
  const c = (cur - prev) / Math.abs(prev)
  return <span className={`change ${c > 0 ? 'up' : c < 0 ? 'down' : ''}`}>{c > 0 ? '▲' : c < 0 ? '▼' : ''} {Math.abs(c * 100).toFixed(1)}%</span>
}

export default function Overview() {
  const { me, can, setView } = useAuth()
  const defs = metricsFor(me)
  const money = moneyKey(me)
  const internal = me?.access.side === 'INTERNAL'
  const { offers, advertisers } = useFilterOptions()
  const [advertiserId, setAdvertiserId] = useState('')
  const [campaignId, setCampaignId] = useState('')
  const [cards, setCards] = useState<{ cur: Totals; prev: Totals }[]>([])
  const [metric, setMetric] = useState(money)
  const [interval, setIntervalKey] = useState<Interval>('date')
  const [series, setSeries] = useState<Report['rows']>([])
  const [topOffers, setTopOffers] = useState<Report['rows']>([])
  const [topPublishers, setTopPublishers] = useState<Report['rows']>([])
  const [error, setError] = useState('')

  const scope = { advertiserId, campaignId }
  const ps = useMemo(periods, [])
  const metricDef = defs.find((d) => d.key === metric) ?? defs[0]
  const cardDefaults = internal ? ['revenue', 'profit', 'conversions', 'installs'] : ['spend', 'conversions', 'installs', 'cpa']
  const tableDefaults = [money, 'conversions', 'installs', ...(internal ? ['profit', 'margin'] : ['cpa'])]
  const cardMetrics = pick(defs, me?.views['overview.cards'], cardDefaults)
  const topCols = pick(defs, me?.views.overview, tableDefaults)

  useEffect(() => {
    setError('')
    Promise.all(ps.map(async (p) => {
      const [c, pr] = await Promise.all([report({ from: p.cur[0], to: p.cur[1], ...scope }), report({ from: p.prev[0], to: p.prev[1], ...scope })])
      return { cur: c.totals, prev: pr.totals }
    })).then(setCards).catch((e) => setError(e.message))
    const [from, to] = [daysAgo(30), daysAgo(1)]
    report({ from, to, groupBy: 'offer', ...scope }).then((r) => setTopOffers(r.rows)).catch(() => {})
    report({ from, to, groupBy: 'publisher', ...scope }).then((r) => setTopPublishers(r.rows)).catch(() => {})
  }, [advertiserId, campaignId])

  useEffect(() => {
    report({ from: daysAgo(INTERVALS[interval].days), to: daysAgo(1), groupBy: interval, ...scope })
      .then((r) => setSeries(r.rows)).catch(() => {})
  }, [advertiserId, campaignId, interval])

  const sortTop = (rows: Report['rows']) => [...rows].sort((a, b) => Number(b[money] ?? 0) - Number(a[money] ?? 0)).slice(0, 8)

  return (
    <section>
      <div className="filters">
        {internal && (
          <label>Advertiser
            <select value={advertiserId} onChange={(e) => { setAdvertiserId(e.target.value); setCampaignId('') }}>
              <option value="">All advertisers</option>
              {advertisers.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
        )}
        <label>Offer
          <select value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
            <option value="">All offers</option>
            {offers.filter((o) => !advertiserId || o.clientId === advertiserId).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </label>
        <ColumnPicker label="Cards" options={defs} value={cardMetrics.map((d) => d.key)} onChange={(c) => setView('overview.cards', c)} />
        <ColumnPicker label="Table columns" options={defs} value={topCols.map((d) => d.key)} onChange={(c) => setView('overview', c)} />
      </div>
      {error && <p className="error">{error}</p>}

      <div className="periods">
        {ps.map((p, i) => (
          <div className="period" key={p.label}>
            <header><strong>{p.label}</strong><span>{p.vs}</span></header>
            {cardMetrics.map((m) => (
              <div className="pm" key={m.key} title={m.hint}>
                <span>{m.label}</span>
                <strong>{cards[i] ? fmt(cards[i].cur[m.key], m.format) : '…'}</strong>
                {cards[i] && <Change cur={cards[i].cur[m.key]} prev={cards[i].prev[m.key]} />}
              </div>
            ))}
          </div>
        ))}
      </div>

      <div className="panel">
        <div className="panel-head">
          <h3>{metricDef.label} <small>{INTERVALS[interval].label.toLowerCase()}, {interval === 'date' ? 'last 30 days' : interval === 'week' ? 'last 12 weeks' : 'last 12 months'}</small></h3>
          <div className="inline">
            <select value={metricDef.key} onChange={(e) => setMetric(e.target.value)} aria-label="Metric">
              {defs.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
            </select>
            <div className="seg" role="group" aria-label="Interval">
              {(Object.keys(INTERVALS) as Interval[]).map((k) => (
                <button key={k} className={interval === k ? 'on' : ''} onClick={() => setIntervalKey(k)}>{INTERVALS[k].label}</button>
              ))}
            </div>
          </div>
        </div>
        <TrendChart name={metricDef.label} format={metricDef.format}
          points={periodLabels(interval, daysAgo(INTERVALS[interval].days), daysAgo(1)).map((label) => {
            const r = series.find((x) => x[interval] === label)
            return { label, value: r ? (r[metricDef.key] as number | null) : null }
          })} />
      </div>

      <div className="two">
        {[['Top offers', 'offer', topOffers], ['Top publishers', 'publisher', topPublishers]].map(([title, dim, rows]) => (
          <div className="panel" key={dim as string}>
            <h3>{title as string} <small>last 30 days {can('reports') && <Link to={`/reports?groupBy=${dim}`}>full report</Link>}</small></h3>
            <table>
              <thead><tr><th>{dim === 'offer' ? 'Offer' : 'Publisher'}</th>{topCols.map((c) => <th key={c.key} className="num">{c.label}</th>)}</tr></thead>
              <tbody>
                {(rows as Report['rows']).length === 0 && <tr><td colSpan={topCols.length + 1} className="hint">No data.</td></tr>}
                {sortTop(rows as Report['rows']).map((r) => (
                  <tr key={String(r[dim as string])}><td>{String(r[dim as string])}</td>
                    {topCols.map((c) => <td key={c.key} className="num">{fmt(r[c.key], c.format)}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </section>
  )
}
