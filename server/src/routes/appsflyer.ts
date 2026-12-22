import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAuth, requireSupervisor } from "../middleware/auth.js";
import { countEvents, recomputeDaily, storeEvents } from "../lib/appsflyer.js";
import { SyncError, syncOffer, tokenConfigured } from "../lib/appsflyerSync.js";

/** Import of AppsFlyer raw installs / in-app events reports into an offer. */
export const appsflyerRouter = Router();
appsflyerRouter.use(requireAuth, requireSupervisor);

const importBody = z.object({
  fileName: z.string().min(1),
  campaignId: z.string().min(1),
  // Only the five columns the dashboard needs; see RawEvent.
  rows: z
    .array(z.object({ t: z.string(), e: z.string(), m: z.string(), s: z.string().optional(), a: z.string() }))
    .min(1)
    .max(1_000_000),
});

appsflyerRouter.post("/import", async (req, res) => {
  const parsed = importBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") });
  const { fileName, campaignId, rows } = parsed.data;

  const offer = await prisma.campaign.findUnique({ where: { id: campaignId } });
  if (!offer) return res.status(400).json({ error: "Unknown offer" });

  const { counts, appIds, skipped, from, to } = countEvents(rows);
  if (!counts.length) return res.status(422).json({ error: "No rows with an event time and event name" });
  if (appIds.size > 1) return res.status(422).json({ error: `File has several apps (${[...appIds].join(", ")}); upload one app per offer` });
  const [appId] = [...appIds];
  if (offer.afAppId && appId && offer.afAppId !== appId) {
    return res.status(422).json({ error: `This file is for app ${appId}, but the offer is set to ${offer.afAppId}` });
  }
  if (!offer.afAppId && appId) await prisma.campaign.update({ where: { id: offer.id }, data: { afAppId: appId } });

  const { publishers } = await storeEvents(offer.id, counts, from, to);
  await recomputeDaily(offer.id, from, to);
  await prisma.upload.create({
    data: { fileName, uploadedBy: req.user!.id, rowCount: rows.length - skipped, errorCount: skipped },
  });

  const events: Record<string, number> = {};
  for (const c of counts) events[c.eventName] = (events[c.eventName] ?? 0) + c.count;
  res.status(201).json({ rows: rows.length - skipped, skipped, from, to, appId: appId ?? null, publishers, events });
});

/** Whether the API token is set (never its value) and the schedule settings. */
appsflyerRouter.get("/status", (_req, res) => {
  res.json({
    tokenConfigured: tokenConfigured(),
    schedule: process.env.APPSFLYER_SYNC === "off" ? null
      : { hourUtc: Number(process.env.APPSFLYER_SYNC_HOUR_UTC ?? 1), days: Number(process.env.APPSFLYER_SYNC_DAYS ?? 7) },
  });
});

appsflyerRouter.get("/runs", async (req, res) => {
  const campaignId = typeof req.query.campaignId === "string" ? req.query.campaignId : undefined;
  const runs = await prisma.syncRun.findMany({
    where: { campaignId: campaignId ?? { not: null } },
    orderBy: { startedAt: "desc" },
    take: 30,
    include: { campaign: { select: { name: true } } },
  });
  res.json(runs.map((r) => ({
    id: r.id, offer: r.campaign?.name, report: r.report, trigger: r.trigger, ok: r.ok, rows: r.rows, error: r.error,
    from: r.from?.toISOString().slice(0, 10), to: r.to?.toISOString().slice(0, 10), startedAt: r.startedAt, finishedAt: r.finishedAt,
  })));
});

/** Pull installs and/or events for an offer and date range now. */
appsflyerRouter.post("/sync", async (req, res) => {
  const parsed = z.object({
    campaignId: z.string().min(1),
    from: z.string().date(),
    to: z.string().date(),
    reports: z.array(z.enum(["installs", "events"])).min(1).default(["installs", "events"]),
  }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "campaignId, from and to (yyyy-mm-dd) are required" });
  const { campaignId, from, to, reports } = parsed.data;
  try {
    res.json(await syncOffer(campaignId, from, to, "manual", reports));
  } catch (e) {
    if (e instanceof SyncError) return res.status(422).json({ error: e.message });
    throw e;
  }
});
