import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { useAuth } from '../auth'
import { download, fmt, metricsFor, moneyKey, RANGES, toCsv, type Totals } from '../metrics'
import { report, useFilterOptions } from './Overview'
import ColumnPicker, { pick } from '../components/ColumnPicker'
import ValueFilter from '../components/ValueFilter'
import ShareReport from '../components/ShareReport'

interface Publisher { id: string; name: string }
interface Config {
  groupBy: string[]; metrics: string[]; range: string; from?: string; to?: string
  advertiserId?: string; campaignId?: string; sourceId?: string; where?: string
}
interface Saved {
  id: string; name: string; config: Config
  /** False when an admin shared it with this user's role. */
  own: boolean
  /** True when the role can't see some of its metrics. */
  limited: boolean
  sharedWith?: string[]
}

const TIME = [{ key: '', label: 'None' }, { key: 'date', label: 'Day' }, { key: 'week', label: 'Week' }, { key: 'month', label: 'Month' }]
const DIMS = [{ key: 'advertiser', label: 'Advertiser', internalOnly: true }, { key: 'offer', label: 'Offer' }, { key: 'publisher', label: 'Publisher' }]
const DIM_LABEL: Record<string, string> = { date: 'Day', week: 'Week of', month: 'Month', advertiser: 'Advertiser', offer: 'Offer', publisher: 'Publisher' }

/** Swaarm-style custom report: pick breakdowns and metrics, save the setup. */
export default function Reports() {
  const { me, setView } = useAuth()
  const internal = me?.access.side === 'INTERNAL'
  const defs = metricsFor(me)
  const defaults = [moneyKey(me), ...(internal ? ['cost', 'profit', 'margin'] : ['cpa']), 'conversions', 'installs']
  const [params] = useSearchParams()
  const { offers, advertisers } = useFilterOptions()
  const [publishers, setPublishers] = useState<Publisher[]>([])
  const [cfg, setCfg] = useState<Config>(() => ({
    groupBy: params.get('groupBy')?.split(',') ?? ['date'],
    metrics: pick(defs, me?.views.reports, defaults).map((d) => d.key),
    range: 'last30',
  }))
  const [data, setData] = useState<{ rows: Record<string, unknown>[]; totals: Totals; truncated: boolean } | null>(null)
  const [sort, setSort] = useState<{ key: string; desc: boolean } | null>(null)
  const [saved, setSaved] = useState<Saved[]>([])
  const [openId, setOpenId] = useState('')
  const [saveName, setSaveName] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    api<Publisher[]>('/stats/publishers').then(setPublishers).catch(() => {})
    api<Saved[]>('/reports').then(setSaved).catch(() => {})
  }, [])

  const [from, to] = cfg.range === 'custom' ? [cfg.from ?? RANGES.custom.get()[0], cfg.to ?? RANGES.custom.get()[1]] : RANGES[cfg.range].get()
  const time = cfg.groupBy.find((g) => ['date', 'week', 'month'].includes(g)) ?? ''
  const dims = [time, ...DIMS.map((d) => d.key).filter((k) => cfg.groupBy.includes(k))].filter(Boolean)
  const cols = pick(defs, cfg.metrics, defaults)
  const set = (patch: Partial<Config>) => setCfg((c) => ({ ...c, ...patch }))

  useEffect(() => {
    setError('')
    report({ from, to, groupBy: dims.join(','), advertiserId: cfg.advertiserId ?? '', campaignId: cfg.campaignId ?? '', sourceId: cfg.sourceId ?? '', where: cfg.where ?? '' })
      .then((r) => { setData(r); setSort(null) })
      .catch((e) => { setError(e.message); setData(null) })
  }, [from, to, dims.join(','), cfg.advertiserId, cfg.campaignId, cfg.sourceId, cfg.where])

  const rows = useMemo(() => {
    if (!data || !sort) return data?.rows ?? []
    const k = sort.key
    return [...data.rows].sort((a, b) => {
      const x = a[k], y = b[k]
      const c = typeof x === 'number' || typeof y === 'number' ? Number(x ?? -Infinity) - Number(y ?? -Infinity) : String(x).localeCompare(String(y))
      return sort.desc ? -c : c
    })
  }, [data, sort])

  const toggleDim = (k: string) => set({ groupBy: cfg.groupBy.includes(k) ? cfg.groupBy.filter((g) => g !== k) : [...cfg.groupBy, k] })
  const setTime = (k: string) => set({ groupBy: [...cfg.groupBy.filter((g) => !['date', 'week', 'month'].includes(g)), ...(k ? [k] : [])] })
  /** Reset goes back to the defaults. Changing an open report's columns doesn't touch your usual ones. */
  const setMetrics = (metrics: string[]) => { set({ metrics }); if (!openId) setView('reports', metrics) }
  const header = (key: string, label: string, num = false) => (
    <th key={key} className={`sortable ${num ? 'num' : ''}`} onClick={() => setSort({ key, desc: sort?.key === key ? !sort.desc : num })}
      aria-sort={sort?.key === key ? (sort.desc ? 'descending' : 'ascending') : undefined}>
      {label}{sort?.key === key ? (sort.desc ? ' ▼' : ' ▲') : ''}
    </th>
  )

  const exportCsv = () => {
    const columns = [...dims.map((d) => ({ key: d, label: DIM_LABEL[d] })), ...cols.map((c) => ({ key: c.key, label: c.label }))]
    download(`report_${from}_${to}.csv`, toCsv(columns, rows))
  }
  const saveReport = async () => {
    try {
      const r = await api<Saved>('/reports', { method: 'PUT', body: JSON.stringify({ name: saveName, config: { ...cfg, ...(cfg.range === 'custom' ? { from, to } : {}) } }) })
      setSaved((s) => [...s.filter((x) => !(x.own && x.name === r.name)), r].sort((a, b) => a.name.localeCompare(b.name)))
      setOpenId(r.id)
    } catch (e) { setError((e as Error).message) }
  }
  const loadReport = (id: string) => {
    const r = saved.find((s) => s.id === id)
    setOpenId(r?.id ?? '')
    setSaveName(r?.name ?? '')
    if (r) setCfg(r.config)
  }
  const deleteReport = async (id: string) => {
    await api(`/reports/${id}`, { method: 'DELETE' }).catch(() => {})
    setSaved((s) => s.filter((x) => x.id !== id))
  }
  const current = saved.find((s) => s.own && s.name === saveName.trim())
  const open = saved.find((s) => s.id === openId)
  const [mine, shared] = [saved.filter((s) => s.own), saved.filter((s) => !s.own)]

  return (
    <section className="reports">
      <div className="filters">
        <label>Saved reports
          <select value={open?.id ?? ''} onChange={(e) => loadReport(e.target.value)}>
            <option value="">—</option>
            {mine.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            {shared.length > 0 && <optgroup label="Shared with you">{shared.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>}
          </select>
        </label>
        <label>Date range
          <select value={cfg.range} onChange={(e) => set({ range: e.target.value, from, to })}>
            {Object.entries(RANGES).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}
          </select>
        </label>
        {cfg.range === 'custom' && <>
          <label>From<input type="date" value={from} max={to} onChange={(e) => set({ from: e.target.value })} /></label>
          <label>To<input type="date" value={to} min={from} onChange={(e) => set({ to: e.target.value })} /></label>
        </>}
        {internal && (
          <label>Advertiser
            <select value={cfg.advertiserId ?? ''} onChange={(e) => set({ advertiserId: e.target.value || undefined, campaignId: undefined })}>
              <option value="">All</option>
              {advertisers.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
        )}
        <label>Offer
          <select value={cfg.campaignId ?? ''} onChange={(e) => set({ campaignId: e.target.value || undefined })}>
            <option value="">All</option>
            {offers.filter((o) => !cfg.advertiserId || o.clientId === cfg.advertiserId).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </label>
        <label>Publisher
          <select value={cfg.sourceId ?? ''} onChange={(e) => set({ sourceId: e.target.value || undefined })}>
            <option value="">All</option>
            {publishers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <ColumnPicker options={defs} value={cols.map((d) => d.key)} onChange={setMetrics} />
        <ValueFilter defs={defs} value={cfg.where ?? ''} onChange={(w) => set({ where: w || undefined })} />
      </div>

      <div className="builder">
        <fieldset>
          <legend>Break down by</legend>
          <div className="seg" role="group" aria-label="Time">
            {TIME.map((t) => <button key={t.key} className={time === t.key ? 'on' : ''} onClick={() => setTime(t.key)}>{t.label}</button>)}
          </div>
          {DIMS.filter((d) => internal || !d.internalOnly).map((d) => (
            <label key={d.key} className="chip"><input type="checkbox" checked={cfg.groupBy.includes(d.key)} onChange={() => toggleDim(d.key)} />{d.label}</label>
          ))}
        </fieldset>
      </div>

      {error && <p className="error">{error}</p>}
      {open?.limited && <p className="hint">Some metrics or filters in this report aren't part of your role, so they were left out.</p>}

      <div className="panel">
        <div className="panel-head">
          <h3>{from} → {to} <small>{rows.length.toLocaleString()} rows{data?.truncated && ' (first 5,000 only; narrow the report)'}</small></h3>
          <div className="inline">
            <input value={saveName} onChange={(e) => setSaveName(e.target.value)} placeholder="Report name" aria-label="Report name" />
            <button disabled={!saveName.trim()} onClick={saveReport}>{current ? 'Update' : 'Save'}</button>
            {current && <button onClick={() => { deleteReport(current.id); setSaveName(''); setOpenId('') }}>Delete</button>}
            {current && me?.access.isAdmin && <ShareReport key={current.id} reportId={current.id} value={current.sharedWith ?? []}
              onChange={(sharedWith) => setSaved((s) => s.map((x) => (x.id === current.id ? { ...x, sharedWith } : x)))} />}
            <button disabled={!rows.length} onClick={exportCsv}>Export CSV</button>
          </div>
        </div>
        <div className="scroll">
          <table>
            <thead><tr>{dims.map((d) => header(d, DIM_LABEL[d]))}{cols.map((c) => header(c.key, c.label, true))}</tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={dims.length + cols.length || 1} className="hint">No data for these filters.</td></tr>}
              {dims.length > 0 && rows.map((r, i) => (
                <tr key={i}>{dims.map((d) => <td key={d}>{String(r[d] ?? '')}</td>)}{cols.map((c) => <td key={c.key} className="num">{fmt(r[c.key], c.format)}</td>)}</tr>
              ))}
            </tbody>
            {data && (
              <tfoot><tr>{dims.length > 0 && <th colSpan={dims.length}>Total</th>}{cols.map((c) => <th key={c.key} className="num">{fmt(data.totals[c.key], c.format)}</th>)}</tr></tfoot>
            )}
          </table>
        </div>
      </div>
    </section>
  )
}
