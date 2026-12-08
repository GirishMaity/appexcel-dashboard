import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAuth, requireSupervisor } from "../middleware/auth.js";

export const usersRouter = Router();
usersRouter.use(requireAuth, requireSupervisor);

const publicFields = {
  id: true, email: true, name: true, role: true, active: true, clientId: true,
  campaigns: { select: { campaignId: true } },
} as const;

usersRouter.get("/", async (_req, res) => {
  res.json(await prisma.user.findMany({ select: publicFields, orderBy: { createdAt: "asc" } }));
});

const createBody = z.object({
  email: z.string().email(),
  name: z.string().min(1),
  password: z.string().min(8),
  clientId: z.string(),
  campaignIds: z.array(z.string()).default([]),
});

/** Supervisors create client users only. */
usersRouter.post("/", async (req, res) => {
  const parsed = createBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { email, name, password, clientId, campaignIds } = parsed.data;
  const user = await prisma.user.create({
    data: {
      email: email.toLowerCase(), name, role: "CLIENT", clientId,
      passwordHash: await bcrypt.hash(password, 10),
      campaigns: { create: campaignIds.map((campaignId) => ({ campaignId })) },
    },
    select: publicFields,
  });
  res.status(201).json(user);
});

const updateBody = z.object({
  name: z.string().min(1).optional(),
  active: z.boolean().optional(),
  password: z.string().min(8).optional(),
  campaignIds: z.array(z.string()).optional(),
});

usersRouter.patch("/:id", async (req, res) => {
  const parsed = updateBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { name, active, password, campaignIds } = parsed.data;
  const id = req.params.id;
  const user = await prisma.$transaction(async (tx) => {
    if (campaignIds) {
      await tx.campaignAssignment.deleteMany({ where: { userId: id } });
      await tx.campaignAssignment.createMany({ data: campaignIds.map((campaignId) => ({ userId: id, campaignId })) });
    }
    return tx.user.update({
      where: { id },
      data: { name, active, ...(password ? { passwordHash: await bcrypt.hash(password, 10) } : {}) },
      select: publicFields,
    });
  });
  res.json(user);
});
