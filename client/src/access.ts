/** Mirrors server/src/lib/access.ts. The server enforces these; the client only uses them to show the right screens. */
export type Side = 'INTERNAL' | 'CLIENT'
export interface Access {
  id: string; name: string; side: Side; isAdmin: boolean; allOffers: boolean
  permissions: string[]; metrics: string[]
}

export const PAGES = [
  { key: 'overview', label: 'Overview', path: '/' },
  { key: 'reports', label: 'Reports', path: '/reports' },
  { key: 'publishers', label: 'Publishers', path: '/publishers' },
  { key: 'funnel', label: 'Funnel', path: '/funnel' },
  { key: 'daily', label: 'Daily data', path: '/daily' },
]
export const TOOLS = [
  { key: 'corrections', label: 'Correct daily numbers', path: '' },
  { key: 'offers', label: 'Offers and rates', path: '/offers' },
  { key: 'appsflyer', label: 'AppsFlyer import', path: '/appsflyer' },
  { key: 'upload', label: 'Upload reports', path: '/upload' },
]
