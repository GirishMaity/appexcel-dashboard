import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAny, requireAuth } from "../middleware/auth.js";
import { recomputeDaily } from "../lib/appsflyer.js";

/** Reference data for the tools that change data: clients, sources, campaigns. */
export const adminRouter = Router();
adminRouter.use(requireAuth, requireAny("offers", "appsflyer", "upload"));
const offersOnly = requireAny("offers");

adminRouter.get("/clients", async (_req, res) => {
  res.json(await prisma.client.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }));
});

adminRouter.post("/clients", requireAny("offers", "upload"), async (req, res) => {
  const parsed = z.object({ name: z.string().trim().min(1) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Client name required" });
  const existing = await prisma.client.findUnique({ where: { name: parsed.data.name } });
  if (existing) return res.status(409).json({ error: "A client with that name exists" });
  res.status(201).json(await prisma.client.create({ data: parsed.data, select: { id: true, name: true } }));
});

adminRouter.get("/sources", async (_req, res) => {
  res.json(await prisma.source.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, kind: true } }));
});

const offerSelect = {
  id: true, name: true, clientId: true, afAppId: true, afTimezone: true, payoutEvent: true, revenueRate: true, costRate: true,
  client: { select: { name: true } },
} as const;

/** Offers (campaigns) with their AppsFlyer app. Payout rates only for roles with the Offers screen. */
adminRouter.get("/campaigns", async (req, res) => {
  const clientId = typeof req.query.clientId === "string" ? req.query.clientId : undefined;
  res.json(
    await prisma.campaign.findMany({
      where: clientId ? { clientId } : {},
      orderBy: [{ client: { name: "asc" } }, { name: "asc" }],
      select: req.user!.access.permissions.includes("offers") ? offerSelect : { ...offerSelect, revenueRate: false, costRate: false },
    }),
  );
});

const offerFields = z.object({
  name: z.string().trim().min(1),
  afAppId: z.string().trim().nullable().transform((v) => v || null),
  afTimezone: z.string().trim().nullable().transform((v) => v || null)
    .refine((v) => { if (!v) return true; try { new Intl.DateTimeFormat("en", { timeZone: v }); return true; } catch { return false; } },
      "Use a timezone name like Asia/Kuala_Lumpur"),
  payoutEvent: z.string().trim().min(1),
  revenueRate: z.coerce.number().min(0),
  costRate: z.coerce.number().min(0),
});

adminRouter.post("/campaigns", offersOnly, async (req, res) => {
  const parsed = offerFields.partial({ afAppId: true, afTimezone: true, payoutEvent: true, revenueRate: true, costRate: true })
    .extend({ clientId: z.string().min(1) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") });
  const exists = await prisma.campaign.findUnique({ where: { clientId_name: { clientId: parsed.data.clientId, name: parsed.data.name } } });
  if (exists) return res.status(409).json({ error: "This advertiser already has an offer with that name" });
  res.status(201).json(await prisma.campaign.create({ data: parsed.data, select: offerSelect }));
});

/** Changing the payout event or rates recomputes revenue and spend for all of the offer's days. */
adminRouter.patch("/campaigns/:id", offersOnly, async (req, res) => {
  const parsed = offerFields.partial().safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") });
  const id = String(req.params.id);
  if (!(await prisma.campaign.findUnique({ where: { id } }))) return res.status(404).json({ error: "Unknown offer" });
  const offer = await prisma.campaign.update({ where: { id }, data: parsed.data, select: offerSelect });
  const d = parsed.data;
  if (d.payoutEvent !== undefined || d.revenueRate !== undefined || d.costRate !== undefined) await recomputeDaily(id);
  res.json(offer);
});

/** Event names seen for an offer, most frequent first (for picking the payout event). */
adminRouter.get("/campaigns/:id/events", offersOnly, async (req, res) => {
  const rows = await prisma.eventStat.groupBy({
    by: ["eventName"], where: { campaignId: String(req.params.id) }, _sum: { count: true }, orderBy: { _sum: { count: "desc" } },
  });
  res.json(rows.map((r) => ({ eventName: r.eventName, count: r._sum.count ?? 0 })));
});
