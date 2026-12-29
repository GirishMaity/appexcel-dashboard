import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAdmin, requireAny, requireAuth, type AuthUser } from "../middleware/auth.js";

/** Saved report setups: the user's own, plus those an admin shared with their role. Data access is still checked by /stats/report. */
export const reportsRouter = Router();
reportsRouter.use(requireAuth, requireAny("reports"));

const configSchema = z.object({
  groupBy: z.array(z.string()).max(6),
  metrics: z.array(z.string()).max(20),
  range: z.string().max(20),
  from: z.string().optional(),
  to: z.string().optional(),
  advertiserId: z.string().optional(),
  campaignId: z.string().optional(),
  sourceId: z.string().optional(),
  /** Value filters, as in /stats/report?where= */
  where: z.string().max(500).optional(),
});

/** Drop metrics the reader's role can't see, and say so. */
function fit(config: unknown, user: AuthUser) {
  const c = config as z.infer<typeof configSchema>;
  const can = (m: string) => user.access.metrics.includes(m);
  const metrics = c.metrics.filter(can);
  const filters = (c.where ?? "").split(",").filter(Boolean);
  const kept = filters.filter((f) => can(f.split(":")[0]));
  return { config: { ...c, metrics, where: kept.join(",") || undefined }, limited: metrics.length < c.metrics.length || kept.length < filters.length };
}

reportsRouter.get("/", async (req, res) => {
  const user = req.user!;
  const list = await prisma.savedReport.findMany({
    where: { OR: [{ userId: user.id }, { sharedWith: { some: { id: user.access.id } } }] },
    orderBy: { name: "asc" },
    include: { sharedWith: { select: { id: true } } },
  });
  res.json(list.map((r) => {
    const own = r.userId === user.id;
    return { id: r.id, name: r.name, own, ...fit(r.config, user), ...(own && user.access.isAdmin ? { sharedWith: r.sharedWith.map((s) => s.id) } : {}) };
  }));
});

/** Create, or overwrite the user's report with the same name. */
reportsRouter.put("/", async (req, res) => {
  const parsed = z.object({ name: z.string().trim().min(1).max(80), config: configSchema }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Name and report settings are required" });
  const { name, config } = parsed.data;
  const r = await prisma.savedReport.upsert({
    where: { userId_name: { userId: req.user!.id, name } },
    update: { config },
    create: { userId: req.user!.id, name, config },
    include: { sharedWith: { select: { id: true } } },
  });
  res.json({ id: r.id, name: r.name, own: true, ...fit(r.config, req.user!), sharedWith: r.sharedWith.map((s) => s.id) });
});

/** Choose which roles can open one of your reports. */
reportsRouter.put("/:id/share", requireAdmin, async (req, res) => {
  const parsed = z.object({ roleIds: z.array(z.string()).max(100) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Choose roles" });
  const id = String(req.params.id);
  if (!(await prisma.savedReport.findFirst({ where: { id, userId: req.user!.id } }))) return res.status(404).json({ error: "Report not found" });
  const roles = await prisma.accessRole.findMany({ where: { id: { in: parsed.data.roleIds } }, select: { id: true } });
  await prisma.savedReport.update({ where: { id }, data: { sharedWith: { set: roles } } });
  res.json({ sharedWith: roles.map((r) => r.id) });
});

reportsRouter.delete("/:id", async (req, res) => {
  const { count } = await prisma.savedReport.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
  if (!count) return res.status(404).json({ error: "Report not found" });
  res.json({ ok: true });
});
