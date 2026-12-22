/**
 * Reads an AppsFlyer raw report (installs or in-app events CSV) in the browser
 * and keeps only the five columns the dashboard needs. Device-level columns
 * (IP, IDFA, Customer User ID...) never leave the user's machine.
 */
export interface RawEvent { t: string; e: string; m: string; s: string; a: string }

export interface AppsflyerFile {
  rows: RawEvent[]
  appIds: string[]
  from: string
  to: string
  /** "installs", "events" or "mixed", from the event names. */
  kind: string
  eventNames: number
}

const COLUMNS = { t: 'Event Time', e: 'Event Name', m: 'Media Source', s: 'Site ID', a: 'App ID' } as const

/** Minimal RFC 4180 parser: AppsFlyer quotes fields with commas (Event Value JSON, user agents). */
function* records(text: string): Generator<string[]> {
  const n = text.length
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0
  while (i < n) {
    const rec: string[] = []
    for (;;) {
      let val: string
      if (text.charCodeAt(i) === 34) {
        let j = i + 1
        val = ''
        for (;;) {
          const k = text.indexOf('"', j)
          if (k < 0) { val += text.slice(j); i = n; break }
          if (text.charCodeAt(k + 1) === 34) { val += text.slice(j, k + 1); j = k + 2 }
          else { val += text.slice(j, k); i = k + 1; break }
        }
      } else {
        let k = i
        while (k < n) { const c = text.charCodeAt(k); if (c === 44 || c === 10 || c === 13) break; k++ }
        val = text.slice(i, k)
        i = k
      }
      rec.push(val)
      if (text.charCodeAt(i) === 44) { i++; continue }
      if (text.charCodeAt(i) === 13) i++
      if (text.charCodeAt(i) === 10) i++
      break
    }
    if (rec.length > 1 || rec[0] !== '') yield rec
  }
}

export async function readAppsflyerFile(file: File): Promise<AppsflyerFile> {
  const it = records(await file.text())
  const header = it.next().value
  if (!header) throw new Error('The file is empty')
  const idx = Object.fromEntries(Object.entries(COLUMNS).map(([k, col]) => [k, header.indexOf(col)])) as Record<keyof RawEvent, number>
  const missing = Object.entries(COLUMNS).filter(([k]) => k !== 's' && idx[k as keyof RawEvent] < 0).map(([, c]) => c)
  if (missing.length) throw new Error(`Not an AppsFlyer raw report: missing ${missing.join(', ')}`)

  const rows: RawEvent[] = []
  const appIds = new Set<string>()
  const names = new Set<string>()
  let from = '', to = ''
  for (const r of it) {
    const row = { t: r[idx.t] ?? '', e: r[idx.e] ?? '', m: r[idx.m] ?? '', s: idx.s >= 0 ? r[idx.s] ?? '' : '', a: r[idx.a] ?? '' }
    rows.push(row)
    if (row.a) appIds.add(row.a)
    names.add(row.e)
    const d = row.t.slice(0, 10)
    if (/^\d{4}-\d{2}-\d{2}$/.test(d)) { if (!from || d < from) from = d; if (!to || d > to) to = d }
  }
  const hasInstall = names.has('install')
  const kind = hasInstall && names.size === 1 ? 'installs' : hasInstall ? 'mixed' : 'events'
  return { rows, appIds: [...appIds], from, to, kind, eventNames: names.size }
}
