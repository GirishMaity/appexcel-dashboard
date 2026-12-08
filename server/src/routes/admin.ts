import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAuth, requireSupervisor } from "../middleware/auth.js";

/** Supervisor-only reference data: clients, sources, campaigns. */
export const adminRouter = Router();
adminRouter.use(requireAuth, requireSupervisor);

adminRouter.get("/clients", async (_req, res) => {
  res.json(await prisma.client.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }));
});

adminRouter.post("/clients", async (req, res) => {
  const parsed = z.object({ name: z.string().trim().min(1) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Client name required" });
  const existing = await prisma.client.findUnique({ where: { name: parsed.data.name } });
  if (existing) return res.status(409).json({ error: "A client with that name exists" });
  res.status(201).json(await prisma.client.create({ data: parsed.data, select: { id: true, name: true } }));
});

adminRouter.get("/sources", async (_req, res) => {
  res.json(await prisma.source.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, kind: true } }));
});

adminRouter.get("/campaigns", async (req, res) => {
  const clientId = typeof req.query.clientId === "string" ? req.query.clientId : undefined;
  res.json(
    await prisma.campaign.findMany({
      where: clientId ? { clientId } : {},
      orderBy: { name: "asc" },
      select: { id: true, name: true, clientId: true },
    }),
  );
});
