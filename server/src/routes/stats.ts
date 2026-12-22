import { Router, type Request } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { requireAuth, visibleCampaignIds } from "../middleware/auth.js";

/**
 * Dashboard reads. Everything here reads the "EffectiveStat" view, so admin
 * overrides are applied for every role. Only supervisors get the fetched values
 * and the list of overridden fields alongside.
 */
export const statsRouter = Router();
statsRouter.use(requireAuth);

const filters = z.object({
  from: z.string().date(),
  to: z.string().date(),
  campaignId: z.string().optional(),
  sourceId: z.string().optional(),
});

class Forbidden extends Error {}

/** WHERE clause for the filters, always scoped to what the user may see. */
async function whereFor(req: Request, f: z.infer<typeof filters>): Promise<Prisma.Sql | null> {
  const allowed = await visibleCampaignIds(req.user!);
  if (f.campaignId && allowed && !allowed.includes(f.campaignId)) throw new Forbidden("Not your campaign");
  if (allowed && allowed.length === 0) return null; // client user with no campaigns: nothing to show

  const parts = [Prisma.sql`e."date" BETWEEN ${f.from}::date AND ${f.to}::date`];
  if (f.campaignId) parts.push(Prisma.sql`e."campaignId" = ${f.campaignId}`);
  else if (allowed) parts.push(Prisma.sql`e."campaignId" IN (${Prisma.join(allowed)})`);
  if (f.sourceId) parts.push(Prisma.sql`e."sourceId" = ${f.sourceId}`);
  return Prisma.join(parts, " AND ");
}

const num = (v: unknown) => (v == null ? 0 : Number(v));

/**
 * Summed totals with ratios derived from the sums.
 * (Averaging per-day CPI/ROAS would give wrong answers.)
 */
statsRouter.get("/summary", async (req, res) => {
  const parsed = filters.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  let where: Prisma.Sql | null;
  try { where = await whereFor(req, parsed.data); } catch (e) {
    if (e instanceof Forbidden) return res.status(403).json({ error: e.message });
    throw e;
  }

  const rows = where
    ? await prisma.$queryRaw<Record<string, unknown>[]>`
        SELECT SUM(e."clicks") AS clicks, SUM(e."installs") AS installs, SUM(e."actions") AS actions,
               SUM(e."spend") AS spend, SUM(e."revenue") AS revenue
        FROM "EffectiveStat" e WHERE ${where}`
    : [{}];
  const s = rows[0];
  const [clicks, installs, actions, spend, revenue] = ["clicks", "installs", "actions", "spend", "revenue"].map((k) => num(s[k]));

  res.json({
    clicks, installs, actions, spend, revenue,
    cpi: installs ? spend / installs : null,
    cpa: actions ? spend / actions : null,
    roas: spend ? revenue / spend : null,
  });
});

const rowsQuery = filters.extend({
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

/** Day-level rows, newest first. */
statsRouter.get("/rows", async (req, res) => {
  const parsed = rowsQuery.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  let where: Prisma.Sql | null;
  try { where = await whereFor(req, parsed.data); } catch (e) {
    if (e instanceof Forbidden) return res.status(403).json({ error: e.message });
    throw e;
  }
  if (!where) return res.json({ total: 0, rows: [] });

  const { limit, offset } = parsed.data;
  const [{ total }] = await prisma.$queryRaw<{ total: bigint }[]>`
    SELECT COUNT(*) AS total FROM "EffectiveStat" e WHERE ${where}`;
  const raw = await prisma.$queryRaw<Record<string, unknown>[]>`
    SELECT e.*, c."name" AS "campaign", s."name" AS "source"
    FROM "EffectiveStat" e
    JOIN "Campaign" c ON c."id" = e."campaignId"
    JOIN "Source" s ON s."id" = e."sourceId"
    WHERE ${where}
    ORDER BY e."date" DESC, c."name", s."name"
    LIMIT ${limit} OFFSET ${offset}`;

  const supervisor = req.user!.role === "SUPERVISOR";
  const rows = raw.map((r) => ({
    id: r.id,
    date: (r.date as Date).toISOString().slice(0, 10),
    campaign: r.campaign,
    source: r.source,
    clicks: num(r.clicks), installs: num(r.installs), actions: num(r.actions),
    spend: num(r.spend), revenue: num(r.revenue),
    ...(supervisor
      ? {
          overridden: r.overriddenFields as string[],
          fetched: {
            clicks: num(r.fetchedClicks), installs: num(r.fetchedInstalls), actions: num(r.fetchedActions),
            spend: num(r.fetchedSpend), revenue: num(r.fetchedRevenue),
          },
        }
      : {}),
  }));
  res.json({ total: Number(total), rows });
});

statsRouter.get("/campaigns", async (req, res) => {
  const allowed = await visibleCampaignIds(req.user!);
  res.json(
    await prisma.campaign.findMany({
      where: allowed ? { id: { in: allowed } } : {},
      select: { id: true, name: true, clientId: true },
      orderBy: { name: "asc" },
    }),
  );
});

/** Event counts (installs and in-app events) for the filters: the funnel. */
statsRouter.get("/events", async (req, res) => {
  const parsed = filters.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  let where: Prisma.Sql | null;
  try { where = await whereFor(req, parsed.data); } catch (e) {
    if (e instanceof Forbidden) return res.status(403).json({ error: e.message });
    throw e;
  }
  if (!where) return res.json([]);
  const rows = await prisma.$queryRaw<{ eventName: string; count: bigint }[]>`
    SELECT e."eventName", SUM(e."count") AS count FROM "EventStat" e WHERE ${where}
    GROUP BY e."eventName" ORDER BY count DESC`;
  res.json(rows.map((r) => ({ eventName: r.eventName, count: Number(r.count) })));
});
