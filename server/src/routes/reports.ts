import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAuth } from "../middleware/auth.js";

/** Saved report setups, private to each user. Data access is still checked by /stats/report. */
export const reportsRouter = Router();
reportsRouter.use(requireAuth);

reportsRouter.get("/", async (req, res) => {
  res.json(await prisma.savedReport.findMany({
    where: { userId: req.user!.id }, orderBy: { name: "asc" }, select: { id: true, name: true, config: true },
  }));
});

const body = z.object({
  name: z.string().trim().min(1).max(80),
  config: z.object({
    groupBy: z.array(z.string()).max(6),
    metrics: z.array(z.string()).max(20),
    range: z.string().max(20),
    from: z.string().optional(),
    to: z.string().optional(),
    advertiserId: z.string().optional(),
    campaignId: z.string().optional(),
    sourceId: z.string().optional(),
  }),
});

/** Create, or overwrite the user's report with the same name. */
reportsRouter.put("/", async (req, res) => {
  const parsed = body.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Name and report settings are required" });
  const { name, config } = parsed.data;
  res.json(await prisma.savedReport.upsert({
    where: { userId_name: { userId: req.user!.id, name } },
    update: { config },
    create: { userId: req.user!.id, name, config },
    select: { id: true, name: true, config: true },
  }));
});

reportsRouter.delete("/:id", async (req, res) => {
  const { count } = await prisma.savedReport.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
  if (!count) return res.status(404).json({ error: "Report not found" });
  res.json({ ok: true });
});
