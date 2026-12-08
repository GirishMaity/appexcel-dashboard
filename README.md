# Appexcel Campaign Performance Dashboard

React (Vite) client + Express/Prisma API + Postgres.

## First run

1. Start Docker Desktop, then: `npm run db:up`
2. `npm install`
3. Edit `server/.env` (copied from `.env.example`): set `JWT_SECRET` and the seed supervisor password.
4. `npm run db:migrate` (creates tables) then `npm run db:seed` (supervisor + "Manual upload" source)
5. In two terminals: `npm run dev:server` and `npm run dev:client`, then open http://localhost:5173

## Layout

- `server/prisma/schema.prisma` — data model. All metrics land in `DailyStat` (campaign × source × day); CPI/CPA/ROAS are derived from sums at query time.
- `server/src/middleware/auth.ts` — session cookie, roles, and `visibleCampaignIds()` which scopes every client query.
- `client/src/pages` — Login, Dashboard, Users (supervisor only).
