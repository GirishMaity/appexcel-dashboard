import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { requireAuth, visibleCampaignIds } from "../middleware/auth.js";

export const statsRouter = Router();
statsRouter.use(requireAuth);

const query = z.object({
  from: z.string().date(),
  to: z.string().date(),
  campaignId: z.string().optional(),
  sourceId: z.string().optional(),
});

/**
 * Summed totals for the filters, with ratios derived from the sums.
 * (Averaging per-day CPI/ROAS would give wrong answers.)
 */
statsRouter.get("/summary", async (req, res) => {
  const parsed = query.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { from, to, campaignId, sourceId } = parsed.data;

  const allowed = await visibleCampaignIds(req.user!);
  if (campaignId && allowed && !allowed.includes(campaignId)) return res.status(403).json({ error: "Not your campaign" });

  const where: Prisma.DailyStatWhereInput = {
    date: { gte: new Date(from), lte: new Date(to) },
    ...(sourceId ? { sourceId } : {}),
    campaignId: campaignId ?? (allowed ? { in: allowed } : undefined),
  };

  const agg = await prisma.dailyStat.aggregate({
    where,
    _sum: { clicks: true, installs: true, actions: true, spend: true, revenue: true },
  });
  const s = agg._sum;
  const spend = Number(s.spend ?? 0);
  const revenue = Number(s.revenue ?? 0);
  const installs = s.installs ?? 0;
  const actions = s.actions ?? 0;

  res.json({
    clicks: s.clicks ?? 0,
    installs,
    actions,
    spend,
    revenue,
    cpi: installs ? spend / installs : null,
    cpa: actions ? spend / actions : null,
    roas: spend ? revenue / spend : null,
  });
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
