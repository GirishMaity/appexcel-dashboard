import type { Side } from './access'
import type { Me } from './api'

/**
 * Metric definitions shared by the overview, reports and publisher pages.
 * The server decides which metrics a role receives (clients never get cost,
 * profit or margin); these only label and format them.
 */
export type Format = 'int' | 'money' | 'pct' | 'rate'
export interface MetricDef { key: string; label: string; format: Format; hint: string }

const INTERNAL: MetricDef[] = [
  { key: 'revenue', label: 'Revenue', format: 'money', hint: 'Earned from advertisers (conversions × earn rate)' },
  { key: 'cost', label: 'Cost', format: 'money', hint: 'Paid to publishers (conversions × pay rate)' },
  { key: 'profit', label: 'Profit', format: 'money', hint: 'Revenue − cost' },
  { key: 'margin', label: 'Margin', format: 'pct', hint: 'Profit ÷ revenue' },
  { key: 'conversions', label: 'Conversions', format: 'int', hint: "Count of each offer's payout event" },
  { key: 'installs', label: 'Installs', format: 'int', hint: 'AppsFlyer installs' },
  { key: 'clicks', label: 'Clicks', format: 'int', hint: 'Clicks (not in AppsFlyer raw data yet)' },
  { key: 'cvr', label: 'Install → conv.', format: 'pct', hint: 'Conversions ÷ installs' },
  { key: 'cr', label: 'CR', format: 'pct', hint: 'Conversions ÷ clicks' },
  { key: 'ecpi', label: 'eCPI', format: 'rate', hint: 'Revenue ÷ installs' },
  { key: 'ecpa', label: 'eCPA', format: 'rate', hint: 'Revenue ÷ conversions' },
]

const CLIENT: MetricDef[] = [
  { key: 'spend', label: 'Spend', format: 'money', hint: 'What you are billed' },
  { key: 'conversions', label: 'Conversions', format: 'int', hint: 'Count of the payout event' },
  { key: 'installs', label: 'Installs', format: 'int', hint: 'AppsFlyer installs' },
  { key: 'clicks', label: 'Clicks', format: 'int', hint: 'Clicks' },
  { key: 'cvr', label: 'Install → conv.', format: 'pct', hint: 'Conversions ÷ installs' },
  { key: 'cr', label: 'CR', format: 'pct', hint: 'Conversions ÷ clicks' },
  { key: 'cpi', label: 'CPI', format: 'rate', hint: 'Spend ÷ installs' },
  { key: 'cpa', label: 'CPA', format: 'rate', hint: 'Spend ÷ conversions' },
]

export const METRICS: Record<Side, MetricDef[]> = { INTERNAL, CLIENT }
/** The metrics this user's role may see. */
export const metricsFor = (me: Me | null) => (me ? METRICS[me.access.side].filter((d) => me.access.metrics.includes(d.key)) : [])
/** The headline metric: revenue for Appexcel, spend for an advertiser, else the first one the role has. */
export const moneyKey = (me: Me | null) => {
  const defs = metricsFor(me)
  return (defs.find((d) => d.key === 'revenue' || d.key === 'spend') ?? defs[0])?.key ?? ''
}

export function fmt(v: unknown, f: Format): string {
  if (v == null || (typeof v === 'number' && !Number.isFinite(v))) return '—'
  const n = Number(v)
  switch (f) {
    case 'int': return Math.round(n).toLocaleString()
    case 'money': return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    case 'rate': return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 })
    case 'pct': return `${(n * 100).toFixed(1)}%`
  }
}

export type Totals = Record<string, number | null>

export const iso = (d: Date) => d.toISOString().slice(0, 10)
export const daysAgo = (n: number) => iso(new Date(Date.now() - n * 86_400_000))

/** Relative ranges used by reports and saved reports. */
export const RANGES: Record<string, { label: string; get: () => [string, string] }> = {
  yesterday: { label: 'Yesterday', get: () => [daysAgo(1), daysAgo(1)] },
  last7: { label: 'Last 7 days', get: () => [daysAgo(7), daysAgo(1)] },
  last30: { label: 'Last 30 days', get: () => [daysAgo(30), daysAgo(1)] },
  mtd: { label: 'Month to date', get: () => { const d = new Date(); return [iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1))), iso(d)] } },
  lastMonth: { label: 'Last month', get: () => { const d = new Date(); return [iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1))), iso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 0)))] } },
  custom: { label: 'Custom', get: () => [daysAgo(30), daysAgo(1)] },
}

export function toCsv(columns: { key: string; label: string }[], rows: Record<string, unknown>[]) {
  const esc = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
  return [columns.map((c) => esc(c.label)).join(','), ...rows.map((r) => columns.map((c) => esc(r[c.key])).join(','))].join('\n')
}

export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  a.click()
  URL.revokeObjectURL(url)
}
