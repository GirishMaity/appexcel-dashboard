import { useEffect, useState } from 'react'
import { api } from '../api'

interface Option { id: string; name: string }
export interface Offer {
  id: string; name: string; clientId: string; client: { name: string }
  afAppId: string | null; afTimezone: string | null; payoutEvent: string; revenueRate: string; costRate: string
}
type Draft = Pick<Offer, 'name' | 'afAppId' | 'afTimezone' | 'payoutEvent' | 'revenueRate' | 'costRate'>

const TIMEZONES: string[] = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? []
const blank: Draft = { name: '', afAppId: '', afTimezone: '', payoutEvent: 'install', revenueRate: '0', costRate: '0' }
const draftOf = (o: Offer): Draft => ({ name: o.name, afAppId: o.afAppId ?? '', afTimezone: o.afTimezone ?? '', payoutEvent: o.payoutEvent, revenueRate: String(Number(o.revenueRate)), costRate: String(Number(o.costRate)) })
const same = (a: Draft, b: Draft) => (Object.keys(a) as (keyof Draft)[]).every((k) => String(a[k] ?? '') === String(b[k] ?? ''))

/**
 * Offers = what Appexcel runs for an advertiser (Swaarm's "offer").
 * Revenue and spend are computed from AppsFlyer conversions x these rates.
 */
export default function Offers() {
  const [advertisers, setAdvertisers] = useState<Option[]>([])
  const [offers, setOffers] = useState<Offer[]>([])
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [events, setEvents] = useState<Record<string, string[]>>({})
  const [newOffer, setNewOffer] = useState<Draft & { clientId: string }>({ ...blank, clientId: '' })
  const [newAdvertiser, setNewAdvertiser] = useState('')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')

  const load = async () => {
    const list = await api<Offer[]>('/admin/campaigns')
    setOffers(list)
    setDrafts(Object.fromEntries(list.map((o) => [o.id, draftOf(o)])))
    const ev = await Promise.all(list.map((o) => api<{ eventName: string }[]>(`/admin/campaigns/${o.id}/events`)))
    setEvents(Object.fromEntries(list.map((o, i) => [o.id, ev[i].map((e) => e.eventName)])))
  }
  useEffect(() => { api<Option[]>('/admin/clients').then(setAdvertisers); load() }, [])

  const run = async (fn: () => Promise<unknown>, msg = '') => {
    setError(''); setSaved('')
    try { await fn(); setSaved(msg) } catch (e) { setError((e as Error).message) }
  }

  const save = (o: Offer) => run(async () => {
    const d = drafts[o.id]
    const updated = await api<Offer>(`/admin/campaigns/${o.id}`, { method: 'PATCH', body: JSON.stringify({ ...d, afAppId: d.afAppId || null, afTimezone: d.afTimezone || null }) })
    setOffers((os) => os.map((x) => (x.id === o.id ? updated : x)))
    setDrafts((ds) => ({ ...ds, [o.id]: draftOf(updated) }))
  }, `Saved ${o.name}. Revenue and spend were recalculated.`)

  const create = () => run(async () => {
    await api('/admin/campaigns', { method: 'POST', body: JSON.stringify({ ...newOffer, afAppId: newOffer.afAppId || null, afTimezone: newOffer.afTimezone || null }) })
    setNewOffer({ ...blank, clientId: newOffer.clientId })
    await load()
  }, 'Offer added.')

  const addAdvertiser = () => run(async () => {
    const c = await api<Option>('/admin/clients', { method: 'POST', body: JSON.stringify({ name: newAdvertiser }) })
    setAdvertisers((as) => [...as, c].sort((a, b) => a.name.localeCompare(b.name)))
    setNewOffer((n) => ({ ...n, clientId: c.id }))
    setNewAdvertiser('')
  })

  const field = (d: Draft, set: (d: Draft) => void, k: keyof Draft, props: React.InputHTMLAttributes<HTMLInputElement> = {}) =>
    <input value={d[k] ?? ''} onChange={(e) => set({ ...d, [k]: e.target.value })} {...props} />

  return (
    <section className="upload">
      <h2>Offers</h2>
      <p className="hint">Revenue = conversions × earn rate; spend = conversions × pay rate. A conversion is the offer's payout event
        ("install" for CPI). Set the app timezone exactly as in AppsFlyer's app settings, or API data arrives in UTC. Changing these recalculates every day already imported. Admin overrides on the dashboard still win.</p>
      {error && <p className="error">{error}</p>}
      {saved && <p className="hint">{saved}</p>}

      <div className="scroll">
        <table className="offers">
          <thead><tr><th>Advertiser</th><th>Offer</th><th>AppsFlyer app ID</th><th>App timezone</th><th>Payout event</th><th>Earn / conv.</th><th>Pay / conv.</th><th /></tr></thead>
          <tbody>
            {offers.map((o) => {
              const d = drafts[o.id]
              if (!d) return null
              const set = (nd: Draft) => setDrafts((ds) => ({ ...ds, [o.id]: nd }))
              return (
                <tr key={o.id}>
                  <td>{o.client.name}</td>
                  <td>{field(d, set, 'name')}</td>
                  <td>{field(d, set, 'afAppId', { placeholder: 'id6480042570' })}</td>
                  <td>{field(d, set, 'afTimezone', { placeholder: 'UTC', list: 'timezones' })}</td>
                  <td>
                    {field(d, set, 'payoutEvent', { list: `ev-${o.id}` })}
                    <datalist id={`ev-${o.id}`}>{(events[o.id] ?? []).map((e) => <option key={e} value={e} />)}</datalist>
                  </td>
                  <td>{field(d, set, 'revenueRate', { type: 'number', min: 0, step: '0.01', className: 'rate' })}</td>
                  <td>{field(d, set, 'costRate', { type: 'number', min: 0, step: '0.01', className: 'rate' })}</td>
                  <td><button disabled={same(d, draftOf(o))} onClick={() => save(o)}>Save</button></td>
                </tr>
              )
            })}
            {offers.length === 0 && <tr><td colSpan={8} className="hint">No offers yet.</td></tr>}
          </tbody>
        </table>
      </div>

      <datalist id="timezones">{TIMEZONES.map((t) => <option key={t} value={t} />)}</datalist>
      <h3>Add an offer</h3>
      <div className="filters">
        <label>Advertiser
          <select value={newOffer.clientId} onChange={(e) => setNewOffer({ ...newOffer, clientId: e.target.value })}>
            <option value="">Choose…</option>
            {advertisers.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        <label>New advertiser
          <span className="inline"><input value={newAdvertiser} onChange={(e) => setNewAdvertiser(e.target.value)} placeholder="e.g. Ryt Bank" />
            <button type="button" disabled={!newAdvertiser.trim()} onClick={addAdvertiser}>Add</button></span>
        </label>
        <label>Offer name{field(newOffer, (d) => setNewOffer({ ...newOffer, ...d }), 'name', { placeholder: 'Rytbank_IOS_CPI' })}</label>
        <label>AppsFlyer app ID{field(newOffer, (d) => setNewOffer({ ...newOffer, ...d }), 'afAppId', { placeholder: 'optional, set on first import' })}</label>
        <label>App timezone{field(newOffer, (d) => setNewOffer({ ...newOffer, ...d }), 'afTimezone', { placeholder: 'as in AppsFlyer, e.g. Asia/Kuala_Lumpur', list: 'timezones' })}</label>
        <label>Payout event{field(newOffer, (d) => setNewOffer({ ...newOffer, ...d }), 'payoutEvent')}</label>
        <label>Earn / conv.{field(newOffer, (d) => setNewOffer({ ...newOffer, ...d }), 'revenueRate', { type: 'number', min: 0, step: '0.01', className: 'rate' })}</label>
        <label>Pay / conv.{field(newOffer, (d) => setNewOffer({ ...newOffer, ...d }), 'costRate', { type: 'number', min: 0, step: '0.01', className: 'rate' })}</label>
        <button className="primary" disabled={!newOffer.clientId || !newOffer.name.trim()} onClick={create}>Add offer</button>
      </div>
    </section>
  )
}
