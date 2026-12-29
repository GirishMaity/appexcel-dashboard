import { useState } from 'react'
import Popover from './Popover'

interface Option { key: string; label: string; hint?: string }

/** The columns to show, in the user's order. Falls back to the defaults when nothing they chose is available to their role. */
export function pick<T extends Option>(options: T[], chosen: string[] | undefined, defaults: string[]): T[] {
  const get = (keys: string[]) => [...new Set(keys)].map((k) => options.find((o) => o.key === k)).filter((o): o is T => !!o)
  const picked = get(chosen ?? [])
  if (picked.length) return picked
  const usual = get(defaults)
  return usual.length ? usual : options.slice(0, 1)
}

/** Choose which columns to show and in what order. onChange([]) means "back to the default". */
export default function ColumnPicker({ options, value, onChange, label = 'Columns' }: {
  options: Option[]; value: string[]; onChange: (columns: string[]) => void; label?: string
}) {
  const [search, setSearch] = useState('')
  const match = (o: Option) => o.label.toLowerCase().includes(search.trim().toLowerCase())
  const shown = value.map((k) => options.find((o) => o.key === k)).filter((o): o is Option => !!o)
  const hidden = options.filter((o) => !value.includes(o.key))

  const move = (key: string, by: number) => {
    const next = [...value]
    const i = next.indexOf(key)
    next.splice(i, 1)
    next.splice(i + by, 0, key)
    onChange(next)
  }

  return (
    <Popover label={<>{label} <small>{shown.length}/{options.length}</small></>} title={label}>
      <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a heading" aria-label="Find a heading" />
      <ul className="picker">
        {shown.filter(match).map((o) => {
          const i = value.indexOf(o.key)
          return (
            <li key={o.key}>
              <label title={o.hint}><input type="checkbox" checked disabled={shown.length === 1} onChange={() => onChange(value.filter((k) => k !== o.key))} />{o.label}</label>
              {!search && <>
                <button type="button" disabled={i === 0} onClick={() => move(o.key, -1)} aria-label={`Move ${o.label} earlier`}>▲</button>
                <button type="button" disabled={i === value.length - 1} onClick={() => move(o.key, 1)} aria-label={`Move ${o.label} later`}>▼</button>
              </>}
            </li>
          )
        })}
        {hidden.filter(match).map((o) => (
          <li key={o.key} className="off">
            <label title={o.hint}><input type="checkbox" checked={false} onChange={() => onChange([...value, o.key])} />{o.label}</label>
          </li>
        ))}
        {!options.some(match) && <li className="hint">No heading matches.</li>}
      </ul>
      <button type="button" className="link" onClick={() => { setSearch(''); onChange([]) }}>Reset to default</button>
    </Popover>
  )
}
