import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { requireAuth, visibleCampaignIds } from "../middleware/auth.js";

/**
 * Dashboard reads. Money comes from the "EffectiveStat" view, so admin
 * overrides are applied for every role.
 *
 * Money meaning: revenue = what Appexcel earns from the advertiser,
 * spend (shown to supervisors as "cost") = what Appexcel pays publishers.
 * Client users are advertisers: they see Appexcel's revenue as their "spend"
 * and never see publisher cost or profit. That rule is enforced here.
 */
export const statsRouter = Router();
statsRouter.use(requireAuth);

const filters = z.object({
  from: z.string().date(),
  to: z.string().date(),
  advertiserId: z.string().optional(),
  campaignId: z.string().optional(),
  sourceId: z.string().optional(),
});
type Filters = z.infer<typeof filters>;

class Forbidden extends Error {}

/** WHERE clause on alias `e` (EffectiveStat or EventStat), always scoped to what the user may see. */
async function whereFor(req: Request, f: Filters): Promise<Prisma.Sql | null> {
  const allowed = await visibleCampaignIds(req.user!);
  if (f.campaignId && allowed && !allowed.includes(f.campaignId)) throw new Forbidden("Not your offer");
  if (allowed && allowed.length === 0) return null; // client user with no offers: nothing to show

  const parts = [Prisma.sql`e."date" BETWEEN ${f.from}::date AND ${f.to}::date`];
  if (f.campaignId) parts.push(Prisma.sql`e."campaignId" = ${f.campaignId}`);
  else if (allowed) parts.push(Prisma.sql`e."campaignId" IN (${Prisma.join(allowed)})`);
  if (f.advertiserId) parts.push(Prisma.sql`e."campaignId" IN (SELECT "id" FROM "Campaign" WHERE "clientId" = ${f.advertiserId})`);
  if (f.sourceId) parts.push(Prisma.sql`e."sourceId" = ${f.sourceId}`);
  return Prisma.join(parts, " AND ");
}

/** Parse filters + scope, answering 400/403 itself. Returns undefined when it already responded. */
async function scoped<T extends z.ZodTypeAny>(req: Request, res: Response, schema: T) {
  const parsed = schema.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") }); return; }
  try {
    return { q: parsed.data as z.infer<T>, where: await whereFor(req, parsed.data as Filters) };
  } catch (e) {
    if (e instanceof Forbidden) { res.status(403).json({ error: e.message }); return; }
    throw e;
  }
}

const num = (v: unknown) => (v == null ? 0 : Number(v));
const ratio = (a: number, b: number) => (b ? a / b : null);

/**
 * Totals -> the metrics a role may see, with ratios derived from sums
 * (averaging per-day ratios gives wrong answers).
 */
function metrics(s: Record<string, unknown>, supervisor: boolean) {
  const clicks = num(s.clicks), installs = num(s.installs), conversions = num(s.actions);
  const revenue = num(s.revenue), cost = num(s.spend);
  const common = { clicks, installs, conversions, cr: ratio(conversions, clicks), cvr: ratio(conversions, installs) };
  if (!supervisor) {
    return { ...common, spend: revenue, cpi: ratio(revenue, installs), cpa: ratio(revenue, conversions) };
  }
  const profit = revenue - cost;
  return {
    ...common, revenue, cost, profit, margin: ratio(profit, revenue),
    ecpi: ratio(revenue, installs), ecpa: ratio(revenue, conversions),
  };
}

const SUMS = Prisma.sql`SUM(e."clicks") AS clicks, SUM(e."installs") AS installs, SUM(e."actions") AS actions,
  SUM(e."spend") AS spend, SUM(e."revenue") AS revenue`;

statsRouter.get("/summary", async (req, res) => {
  const s = await scoped(req, res, filters);
  if (!s) return;
  const rows = s.where ? await prisma.$queryRaw<Record<string, unknown>[]>`SELECT ${SUMS} FROM "EffectiveStat" e WHERE ${s.where}` : [{}];
  res.json(metrics(rows[0], req.user!.role === "SUPERVISOR"));
});

/** Report dimensions: SQL expression and output column. Whitelisted, never user SQL. */
const DIMS = {
  date: { expr: Prisma.sql`to_char(e."date", 'YYYY-MM-DD')` },
  week: { expr: Prisma.sql`to_char(date_trunc('week', e."date"), 'YYYY-MM-DD')` },
  month: { expr: Prisma.sql`to_char(date_trunc('month', e."date"), 'YYYY-MM')` },
  advertiser: { expr: Prisma.sql`cl."name"` },
  offer: { expr: Prisma.sql`c."name"` },
  publisher: { expr: Prisma.sql`s."name"` },
} as const;
type Dim = keyof typeof DIMS;
const TIME: Dim[] = ["date", "week", "month"];

const reportQuery = filters.extend({
  groupBy: z.string().optional().transform((v, ctx) => {
    const dims = (v ? v.split(",") : []).filter(Boolean);
    for (const d of dims) if (!(d in DIMS)) { ctx.addIssue({ code: "custom", message: `Unknown dimension ${d}` }); return z.NEVER; }
    if (dims.filter((d) => TIME.includes(d as Dim)).length > 1) { ctx.addIssue({ code: "custom", message: "Pick one of date, week, month" }); return z.NEVER; }
    return [...new Set(dims)] as Dim[];
  }),
});
const REPORT_LIMIT = 5000;

/**
 * Swaarm-style report: totals grouped by any of date/week/month, advertiser,
 * offer, publisher. No groupBy returns a single totals row.
 */
statsRouter.get("/report", async (req, res) => {
  const s = await scoped(req, res, reportQuery);
  if (!s) return;
  const dims = s.q.groupBy;
  const supervisor = req.user!.role === "SUPERVISOR";
  if (!s.where) return res.json({ rows: [], totals: metrics({}, supervisor), truncated: false });

  const select = dims.map((d) => Prisma.sql`${DIMS[d].expr} AS ${Prisma.raw(`"${d}"`)}`);
  const groupOrder = dims.map((_, i) => Prisma.raw(String(i + 1)));
  const raw = await prisma.$queryRaw<Record<string, unknown>[]>`
    SELECT ${select.length ? Prisma.sql`${Prisma.join(select)},` : Prisma.empty} ${SUMS}
    FROM "EffectiveStat" e
    JOIN "Campaign" c ON c."id" = e."campaignId"
    JOIN "Client" cl ON cl."id" = c."clientId"
    JOIN "Source" s ON s."id" = e."sourceId"
    WHERE ${s.where}
    ${groupOrder.length ? Prisma.sql`GROUP BY ${Prisma.join(groupOrder)}
      HAVING SUM(e."clicks") + SUM(e."installs") + SUM(e."actions") + SUM(e."spend") + SUM(e."revenue") <> 0
      ORDER BY ${Prisma.join(groupOrder)}` : Prisma.empty}
    LIMIT ${REPORT_LIMIT + 1}`;

  const [totalsRow] = await prisma.$queryRaw<Record<string, unknown>[]>`SELECT ${SUMS} FROM "EffectiveStat" e WHERE ${s.where}`;
  res.json({
    rows: raw.slice(0, REPORT_LIMIT).map((r) => ({ ...Object.fromEntries(dims.map((d) => [d, r[d]])), ...metrics(r, supervisor) })),
    totals: metrics(totalsRow, supervisor),
    truncated: raw.length > REPORT_LIMIT,
  });
});

const rowsQuery = filters.extend({
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

/** Day-level rows, newest first. Supervisors also get fetched values for the edit panel. */
statsRouter.get("/rows", async (req, res) => {
  const s = await scoped(req, res, rowsQuery);
  if (!s) return;
  if (!s.where) return res.json({ total: 0, rows: [] });

  const { limit, offset } = s.q;
  const [{ total }] = await prisma.$queryRaw<{ total: bigint }[]>`SELECT COUNT(*) AS total FROM "EffectiveStat" e WHERE ${s.where}`;
  const raw = await prisma.$queryRaw<Record<string, unknown>[]>`
    SELECT e.*, c."name" AS "campaign", s."name" AS "source"
    FROM "EffectiveStat" e
    JOIN "Campaign" c ON c."id" = e."campaignId"
    JOIN "Source" s ON s."id" = e."sourceId"
    WHERE ${s.where}
    ORDER BY e."date" DESC, c."name", s."name"
    LIMIT ${limit} OFFSET ${offset}`;

  const supervisor = req.user!.role === "SUPERVISOR";
  const rows = raw.map((r) => {
    const base = { id: r.id, date: (r.date as Date).toISOString().slice(0, 10), campaign: r.campaign, source: r.source,
      clicks: num(r.clicks), installs: num(r.installs), actions: num(r.actions) };
    if (!supervisor) return { ...base, spend: num(r.revenue) }; // the advertiser's spend = Appexcel revenue
    return {
      ...base, spend: num(r.spend), revenue: num(r.revenue),
      overridden: r.overriddenFields as string[],
      fetched: {
        clicks: num(r.fetchedClicks), installs: num(r.fetchedInstalls), actions: num(r.fetchedActions),
        spend: num(r.fetchedSpend), revenue: num(r.fetchedRevenue),
      },
    };
  });
  res.json({ total: Number(total), rows });
});

/** Offers the user may see (with advertiser), for filters. */
statsRouter.get("/campaigns", async (req, res) => {
  const allowed = await visibleCampaignIds(req.user!);
  const list = await prisma.campaign.findMany({
    where: allowed ? { id: { in: allowed } } : {},
    select: { id: true, name: true, clientId: true, payoutEvent: true, client: { select: { name: true } } },
    orderBy: [{ client: { name: "asc" } }, { name: "asc" }],
  });
  res.json(list.map((c) => ({ id: c.id, name: c.name, clientId: c.clientId, advertiser: c.client.name, payoutEvent: c.payoutEvent })));
});

/** Publishers with data in the user's offers, for filters. */
statsRouter.get("/publishers", async (req, res) => {
  const allowed = await visibleCampaignIds(req.user!);
  if (allowed && allowed.length === 0) return res.json([]);
  res.json(await prisma.source.findMany({
    where: { stats: { some: allowed ? { campaignId: { in: allowed } } : {} } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  }));
});

/** Event counts (installs and in-app events) for the filters: the funnel. */
statsRouter.get("/events", async (req, res) => {
  const s = await scoped(req, res, filters);
  if (!s) return;
  if (!s.where) return res.json([]);
  const rows = await prisma.$queryRaw<{ eventName: string; count: bigint }[]>`
    SELECT e."eventName", SUM(e."count") AS count FROM "EventStat" e WHERE ${s.where}
    GROUP BY e."eventName" ORDER BY count DESC`;
  res.json(rows.map((r) => ({ eventName: r.eventName, count: Number(r.count) })));
});

/**
 * Sub-publisher (AppsFlyer site ID) breakdown: installs and conversions
 * (each offer's payout event). Counts only: money is kept per publisher-day,
 * where admin corrections apply.
 */
statsRouter.get("/sites", async (req, res) => {
  const s = await scoped(req, res, filters);
  if (!s) return;
  if (!s.where) return res.json([]);
  const rows = await prisma.$queryRaw<{ publisher: string; siteId: string; installs: bigint; conversions: bigint }[]>`
    SELECT src."name" AS publisher, e."siteId",
           COALESCE(SUM(e."count") FILTER (WHERE e."eventName" = 'install'), 0) AS installs,
           COALESCE(SUM(e."count") FILTER (WHERE e."eventName" = c."payoutEvent"), 0) AS conversions
    FROM "EventStat" e
    JOIN "Campaign" c ON c."id" = e."campaignId"
    JOIN "Source" src ON src."id" = e."sourceId"
    WHERE ${s.where}
    GROUP BY 1, 2
    HAVING SUM(e."count") FILTER (WHERE e."eventName" IN ('install', c."payoutEvent")) > 0
    ORDER BY installs DESC LIMIT 2000`;
  res.json(rows.map((r) => ({ publisher: r.publisher, siteId: r.siteId, installs: Number(r.installs), conversions: Number(r.conversions) })));
});
