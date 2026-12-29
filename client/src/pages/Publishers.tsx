import { useEffect, useState } from 'react'
import { api } from '../api'
import { useAuth } from '../auth'
import { fmt, metricsFor, moneyKey, RANGES, type Totals } from '../metrics'
import { report, useFilterOptions } from './Overview'
import ColumnPicker, { pick } from '../components/ColumnPicker'
import ValueFilter from '../components/ValueFilter'

interface Site { publisher: string; siteId: string; installs?: number; conversions?: number }

/** Publisher performance, with a drill-down to sub-publishers (AppsFlyer site IDs). */
export default function Publishers() {
  const { me, setView } = useAuth()
  const defs = metricsFor(me)
  const money = moneyKey(me)
  const has = (k: string) => defs.some((d) => d.key === k)
  const { offers } = useFilterOptions()
  const [range, setRange] = useState('last30')
  const [campaignId, setCampaignId] = useState('')
  const [rows, setRows] = useState<(Totals & { publisher: string })[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [sites, setSites] = useState<Site[]>([])
  const [where, setWhere] = useState('')
  const [error, setError] = useState('')
  const [from, to] = RANGES[range].get()
  const defaults = [money, ...(me?.access.side === 'INTERNAL' ? ['cost', 'profit', 'margin'] : []), 'conversions', 'installs', 'cvr', ...(me?.access.side === 'CLIENT' ? ['cpi', 'cpa'] : [])]
  const cols = pick(defs, me?.views.publishers, defaults)

  useEffect(() => {
    setError(''); setOpen(null)
    report({ from, to, groupBy: 'publisher', campaignId, where })
      .then((r) => setRows((r.rows as unknown as (Totals & { publisher: string })[]).sort((a, b) => Number(b[money] ?? 0) - Number(a[money] ?? 0))))
      .catch((e) => setError(e.message))
  }, [from, to, campaignId, where])

  useEffect(() => {
    if (!open) return setSites([])
    api<Site[]>(`/stats/sites?${new URLSearchParams({ from, to, ...(campaignId ? { campaignId } : {}) })}`)
      .then((s) => setSites(s.filter((x) => x.publisher === open)))
      .catch(() => setSites([]))
  }, [open, from, to, campaignId])

  return (
    <section>
      <div className="filters">
        <label>Date range
          <select value={range} onChange={(e) => setRange(e.target.value)}>
            {Object.entries(RANGES).filter(([k]) => k !== 'custom').map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}
          </select>
        </label>
        <label>Offer
          <select value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
            <option value="">All offers</option>
            {offers.map((o) => <option key={o.id} value={o.id}>{o.advertiser} — {o.name}</option>)}
          </select>
        </label>
        <ColumnPicker options={defs} value={cols.map((d) => d.key)} onChange={(c) => setView('publishers', c)} />
        <ValueFilter defs={defs} value={where} onChange={setWhere} />
      </div>
      {error && <p className="error">{error}</p>}
      <div className="panel">
        <h3>Publishers <small>{from} → {to} · click a publisher for its sub-publishers</small></h3>
        <div className="scroll">
          <table className="rows">
            <thead><tr><th>Publisher</th>{cols.map((c) => <th key={c.key} className="num" title={c.hint}>{c.label}</th>)}</tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={cols.length + 1} className="hint">{where ? 'No publishers match these filters.' : 'No data for this range.'}</td></tr>}
              {rows.map((r) => [
                <tr key={r.publisher} className={`clickable ${open === r.publisher ? 'selected' : ''}`} onClick={() => setOpen(open === r.publisher ? null : r.publisher)}>
                  <td>{open === r.publisher ? '▾' : '▸'} {r.publisher}</td>
                  {cols.map((c) => <td key={c.key} className="num">{fmt(r[c.key], c.format)}</td>)}
                </tr>,
                open === r.publisher && (
                  <tr key={`${r.publisher}-sites`} className="sub">
                    <td colSpan={cols.length + 1}>
                      {sites.length === 0 ? <p className="hint">No sub-publisher data (only AppsFlyer imports have site IDs).</p> : (
                        <table>
                          <thead><tr><th>Sub-publisher (site ID)</th>{has('installs') && <th className="num">Installs</th>}{has('conversions') && <th className="num">Conversions</th>}{has('installs') && has('conversions') && <th className="num">Install → conv.</th>}</tr></thead>
                          <tbody>
                            {sites.slice(0, 100).map((s) => (
                              <tr key={s.siteId}><td>{s.siteId || '(none)'}</td>{s.installs != null && <td className="num">{fmt(s.installs, 'int')}</td>}
                                {s.conversions != null && <td className="num">{fmt(s.conversions, 'int')}</td>}
                                {s.installs != null && s.conversions != null && <td className="num">{fmt(s.installs ? s.conversions / s.installs : null, 'pct')}</td>}</tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                      {sites.length > 100 && <p className="hint">Top 100 of {sites.length} by installs.</p>}
                    </td>
                  </tr>
                ),
              ])}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
