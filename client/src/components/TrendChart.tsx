import { useLayoutEffect, useRef, useState } from 'react'
import { fmt, type Format } from '../metrics'

export interface Point { label: string; value: number | null }

const H = 220
const PAD = { top: 12, right: 16, bottom: 28, left: 64 }

/** Nice round axis ticks from 0 to just above max. */
function ticks(max: number): number[] {
  if (max <= 0) return [0, 1]
  const raw = max / 4
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!
  const out: number[] = []
  for (let v = 0; v <= max + step * 0.001; v += step) out.push(v)
  if (out[out.length - 1] < max) out.push(out[out.length - 1] + step)
  return out
}

/**
 * Single-series trend: 2px line with a light area wash, recessive grid,
 * crosshair + tooltip on hover, and a table view for accessibility.
 */
export default function TrendChart({ points, format, name }: { points: Point[]; format: Format; name: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(800)
  const [hover, setHover] = useState<number | null>(null)
  const [table, setTable] = useState(false)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(320, e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const vals = points.map((p) => p.value ?? 0)
  const yt = ticks(Math.max(0, ...vals))
  const yMax = yt[yt.length - 1]
  const iw = width - PAD.left - PAD.right
  const ih = H - PAD.top - PAD.bottom
  const x = (i: number) => PAD.left + (points.length <= 1 ? iw / 2 : (i / (points.length - 1)) * iw)
  const y = (v: number) => PAD.top + ih - (v / yMax) * ih
  // Periods with no data (null) break the line rather than being drawn as zero.
  const segments: number[][] = []
  points.forEach((p, i) => {
    if (p.value == null) return
    if (i > 0 && points[i - 1].value != null && segments.length) segments[segments.length - 1].push(i)
    else segments.push([i])
  })
  const lineOf = (seg: number[]) => seg.map((i, k) => `${k ? 'L' : 'M'}${x(i)},${y(points[i].value!)}`).join('')
  const line = segments.map(lineOf).join('')
  const area = segments.map((seg) => `${lineOf(seg)}L${x(seg[seg.length - 1])},${PAD.top + ih}L${x(seg[0])},${PAD.top + ih}Z`).join('')
  const lone = segments.filter((seg) => seg.length === 1).map((seg) => seg[0])
  const every = Math.max(1, Math.ceil(points.length / Math.floor(iw / 80)))

  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const px = e.clientX - r.left
    const i = points.length <= 1 ? 0 : Math.round((px / r.width) * (points.length - 1))
    setHover(Math.min(points.length - 1, Math.max(0, i)))
  }

  return (
    <div className="chart" ref={ref}>
      {points.length === 0 ? <p className="hint">No data for this range.</p> : (
        <svg width={width} height={H} role="img" aria-label={`${name} over time`}>
          {yt.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} className="grid" />
              <text x={PAD.left - 8} y={y(t)} className="axis" textAnchor="end" dominantBaseline="middle">{fmt(t, format === 'pct' ? 'pct' : 'int')}</text>
            </g>
          ))}
          {points.map((p, i) => i % every === 0 && (
            <text key={p.label} x={x(i)} y={H - 8} className="axis" textAnchor="middle">{p.label}</text>
          ))}
          <path d={area} className="area" />
          <path d={line} className="line" />
          {lone.map((i) => <circle key={i} cx={x(i)} cy={y(points[i].value!)} r={4} className="dot" />)}
          {hover != null && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + ih} className="crosshair" />
              {points[hover].value != null && <circle cx={x(hover)} cy={y(points[hover].value!)} r={5} className="dot" />}
            </g>
          )}
          <rect x={PAD.left} y={PAD.top} width={iw} height={ih} fill="transparent"
            onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
        </svg>
      )}
      {hover != null && points[hover] && (
        <div className="tooltip" style={{ left: Math.min(width - 150, Math.max(0, x(hover) + 12)), top: 8 }}>
          <span>{points[hover].label}</span>
          <strong>{points[hover].value == null ? 'No data' : fmt(points[hover].value, format)}</strong>
          <span>{name}</span>
        </div>
      )}
      {points.length > 0 && <button className="link" onClick={() => setTable(!table)}>{table ? 'Hide table' : 'Show as table'}</button>}
      {table && (
        <table>
          <thead><tr><th>Period</th><th className="num">{name}</th></tr></thead>
          <tbody>{points.map((p) => <tr key={p.label}><td>{p.label}</td><td className="num">{p.value == null ? 'No data' : fmt(p.value, format)}</td></tr>)}</tbody>
        </table>
      )}
    </div>
  )
}
