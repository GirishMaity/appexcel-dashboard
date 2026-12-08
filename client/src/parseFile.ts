import * as XLSX from 'xlsx'

export interface ParsedFile {
  headers: string[]
  rows: Record<string, unknown>[]
}

/** Finds the first array of objects in an uploaded JSON document. */
function rowsFromJson(data: unknown): Record<string, unknown>[] {
  if (Array.isArray(data)) return data.filter((r) => r && typeof r === 'object') as Record<string, unknown>[]
  if (data && typeof data === 'object') {
    for (const v of Object.values(data)) {
      const rows = rowsFromJson(v)
      if (rows.length) return rows
    }
  }
  return []
}

export async function parseFile(file: File): Promise<ParsedFile> {
  let rows: Record<string, unknown>[]
  if (file.name.toLowerCase().endsWith('.json')) {
    rows = rowsFromJson(JSON.parse(await file.text()))
  } else {
    // raw: keep CSV text as-is so "05/11/2026" isn't misread as a US date;
    // XLSX date cells arrive as Excel serial numbers, which the server converts.
    // CSV is decoded as UTF-8 here (SheetJS would assume a Windows code page and garble "₹").
    const isCsv = /\.(csv|txt)$/i.test(file.name)
    const wb = isCsv
      ? XLSX.read(await file.text(), { type: 'string', raw: true })
      : XLSX.read(await file.arrayBuffer(), { raw: true })
    const sheet = wb.Sheets[wb.SheetNames[0]]
    rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { raw: true, defval: '' })
  }
  const headers = [...new Set(rows.flatMap((r) => Object.keys(r)))]
  return { headers, rows }
}

export const FIELDS = [
  { key: 'date', label: 'Date', required: true },
  { key: 'campaign', label: 'Campaign', required: true },
  { key: 'source', label: 'Source / network', required: false },
  { key: 'clicks', label: 'Clicks', required: false },
  { key: 'installs', label: 'Installs', required: false },
  { key: 'actions', label: 'Actions (for CPA)', required: false },
  { key: 'spend', label: 'Spend', required: false },
  { key: 'revenue', label: 'Revenue', required: false },
] as const

export type FieldKey = (typeof FIELDS)[number]['key']
export type Mapping = Partial<Record<FieldKey, string>>

const SYNONYMS: Record<FieldKey, string[]> = {
  date: ['date', 'day', 'report date', 'stat date'],
  campaign: ['campaign', 'campaign name', 'offer', 'offer name'],
  source: ['source', 'network', 'ad network', 'publisher', 'media source', 'partner'],
  clicks: ['clicks', 'click', 'total clicks'],
  installs: ['installs', 'install', 'conversions', 'installations'],
  actions: ['actions', 'events', 'post install events', 'goals', 'registrations'],
  spend: ['spend', 'cost', 'payout', 'amount spent', 'media cost'],
  revenue: ['revenue', 'income', 'sales', 'gross revenue'],
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

export function guessMapping(headers: string[]): Mapping {
  const out: Mapping = {}
  for (const f of FIELDS) {
    const hit = headers.find((h) => SYNONYMS[f.key].includes(norm(h)))
    if (hit) out[f.key] = hit
  }
  return out
}
