import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { FIELDS, guessMapping, parseFile, type FieldKey, type Mapping, type ParsedFile } from '../parseFile'

interface Option { id: string; name: string }
interface SavedMapping { id: string; name: string; mapping: Mapping }
interface Result { imported: number; campaigns: number; errorCount: number; errors: { row: number; message: string }[] }

export default function Upload() {
  const [clients, setClients] = useState<Option[]>([])
  const [sources, setSources] = useState<Option[]>([])
  const [saved, setSaved] = useState<SavedMapping[]>([])
  const [clientId, setClientId] = useState('')
  const [sourceId, setSourceId] = useState('')
  const [newClient, setNewClient] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [parsed, setParsed] = useState<ParsedFile | null>(null)
  const [mapping, setMapping] = useState<Mapping>({})
  const [mappingNote, setMappingNote] = useState('')
  const [saveAs, setSaveAs] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<Result | null>(null)

  useEffect(() => {
    api<Option[]>('/admin/clients').then(setClients)
    api<Option[]>('/admin/sources').then((s) => {
      setSources(s)
      setSourceId((cur) => cur || s.find((x) => x.name === 'Manual upload')?.id || s[0]?.id || '')
    })
    api<SavedMapping[]>('/uploads/mappings').then(setSaved)
  }, [])

  const addClient = async () => {
    setError('')
    try {
      const c = await api<Option>('/admin/clients', { method: 'POST', body: JSON.stringify({ name: newClient }) })
      setClients((cs) => [...cs, c].sort((a, b) => a.name.localeCompare(b.name)))
      setClientId(c.id)
      setNewClient('')
    } catch (e) { setError((e as Error).message) }
  }

  const onFile = async (f: File | null) => {
    setFile(f); setParsed(null); setResult(null); setError('')
    if (!f) return
    try {
      const p = await parseFile(f)
      if (!p.rows.length) throw new Error('No rows found in the file')
      setParsed(p)
      // Prefer a saved mapping whose columns all exist in this file.
      const match = saved.find((s) => Object.values(s.mapping).every((col) => col && p.headers.includes(col)))
      if (match) { setMapping(match.mapping); setMappingNote(`Using saved mapping "${match.name}"`); setSaveAs(match.name) }
      else { setMapping(guessMapping(p.headers)); setMappingNote('Columns guessed from the headers — check them'); setSaveAs('') }
    } catch (e) { setError(`Could not read file: ${(e as Error).message}`) }
  }

  const preview = useMemo(() => parsed?.rows.slice(0, 8) ?? [], [parsed])
  const ready = parsed && clientId && sourceId && mapping.date && mapping.campaign

  const runImport = async () => {
    if (!parsed || !file) return
    setBusy(true); setError(''); setResult(null)
    try {
      const clean = Object.fromEntries(Object.entries(mapping).filter(([, v]) => v))
      setResult(await api<Result>('/uploads/import', {
        method: 'POST',
        body: JSON.stringify({ fileName: file.name, clientId, defaultSourceId: sourceId, mapping: clean, saveMappingAs: saveAs || undefined, rows: parsed.rows }),
      }))
      if (saveAs) api<SavedMapping[]>('/uploads/mappings').then(setSaved)
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <section className="upload">
      <h2>Upload a report</h2>
      <div className="filters">
        <label>Client
          <select value={clientId} onChange={(e) => setClientId(e.target.value)}>
            <option value="">Choose…</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label>New client
          <span className="inline"><input value={newClient} onChange={(e) => setNewClient(e.target.value)} placeholder="Name" />
            <button type="button" disabled={!newClient.trim()} onClick={addClient}>Add</button></span>
        </label>
        <label>Source if not in file
          <select value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
            {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label>File (CSV, XLSX, JSON)
          <input type="file" accept=".csv,.xlsx,.xls,.json" onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
        </label>
      </div>

      {error && <p className="error">{error}</p>}

      {parsed && (
        <>
          <h3>Map columns <small>{parsed.rows.length.toLocaleString()} rows · {mappingNote}</small></h3>
          <div className="mapping">
            {FIELDS.map((f) => (
              <label key={f.key}>{f.label}{f.required && ' *'}
                <select value={mapping[f.key] ?? ''} onChange={(e) => setMapping((m) => ({ ...m, [f.key as FieldKey]: e.target.value || undefined }))}>
                  <option value="">— not in file —</option>
                  {parsed.headers.map((h) => <option key={h} value={h}>{h}</option>)}
                </select>
              </label>
            ))}
          </div>

          <h3>Preview</h3>
          <div className="scroll">
            <table>
              <thead><tr>{FIELDS.map((f) => <th key={f.key}>{f.label}</th>)}</tr></thead>
              <tbody>
                {preview.map((r, i) => (
                  <tr key={i}>{FIELDS.map((f) => <td key={f.key}>{mapping[f.key] ? String(r[mapping[f.key]!] ?? '') : ''}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="filters">
            <label>Save mapping as (optional)<input value={saveAs} onChange={(e) => setSaveAs(e.target.value)} placeholder="e.g. Swaarm daily export" /></label>
            <button className="primary" disabled={!ready || busy} onClick={runImport}>{busy ? 'Importing…' : 'Import'}</button>
          </div>
          {!clientId && <p className="hint">Choose a client before importing.</p>}
        </>
      )}

      {result && (
        <div className="result">
          <p><strong>{result.imported.toLocaleString()}</strong> day/campaign/source rows imported across {result.campaigns} campaigns.
            {result.errorCount > 0 && <> {result.errorCount} rows skipped.</>}</p>
          {result.errors.length > 0 && (
            <ul>{result.errors.map((e) => <li key={e.row}>Row {e.row}: {e.message}</li>)}</ul>
          )}
        </div>
      )}
    </section>
  )
}
