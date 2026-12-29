import { useState } from 'react'
import Popover from './Popover'
import type { MetricDef } from '../metrics'

const OPS: Record<string, string> = { gt: 'over', gte: 'at least', lt: 'under', lte: 'at most' }

/** Keep only rows whose numbers match, e.g. "Installs over 100". Value is the API's form: "installs:gt:100,cvr:gte:0.1". */
export default function ValueFilter({ defs, value, onChange }: { defs: MetricDef[]; value: string; onChange: (where: string) => void }) {
  const [metric, setMetric] = useState(defs[0]?.key ?? '')
  const [op, setOp] = useState('gt')
  const [amount, setAmount] = useState('')
  const filters = value ? value.split(',') : []
  const def = defs.find((d) => d.key === metric) ?? defs[0]
  const pct = def?.format === 'pct'
  const valid = amount.trim() !== '' && Number.isFinite(Number(amount))

  const add = () => {
    if (!valid || !def) return
    // Percentages are typed as 10 and sent as 0.1; rounding hides float noise like 0.07 * 100.
    const n = pct ? Number((Number(amount) / 100).toPrecision(12)) : Number(amount)
    onChange([...filters, `${def.key}:${op}:${n}`].join(','))
    setAmount('')
  }
  const text = (f: string) => {
    const [k, o, v] = f.split(':')
    const d = defs.find((x) => x.key === k)
    const n = d?.format === 'pct' ? `${Number((Number(v) * 100).toPrecision(12))}%` : Number(v).toLocaleString(undefined, { maximumFractionDigits: 4 })
    return `${d?.label ?? k} ${OPS[o]} ${n}`
  }

  return (
    <>
      <Popover label={<>Filter rows{filters.length > 0 && <small> {filters.length}</small>}</>} title="Filter rows by value" active={filters.length > 0}>
        <form className="value-filter" onSubmit={(e) => { e.preventDefault(); add() }}>
          <select value={def?.key} onChange={(e) => setMetric(e.target.value)} aria-label="Metric">
            {defs.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}
          </select>
          <select value={op} onChange={(e) => setOp(e.target.value)} aria-label="Condition">
            {Object.entries(OPS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <span className="amount"><input type="number" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Value" />{pct && '%'}</span>
          <button className="primary" disabled={!valid || filters.length >= 10}>Add</button>
        </form>
        <p className="hint">Rows must match every filter.</p>
      </Popover>
      {filters.map((f, i) => (
        <span key={`${f}-${i}`} className="chip">{text(f)}
          <button type="button" aria-label={`Remove filter ${text(f)}`} onClick={() => onChange(filters.filter((_, j) => j !== i).join(','))}>×</button>
        </span>
      ))}
    </>
  )
}
