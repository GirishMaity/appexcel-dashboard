import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAdmin, requireAuth } from "../middleware/auth.js";

export const usersRouter = Router();
usersRouter.use(requireAuth, requireAdmin);

const publicFields = {
  id: true, email: true, name: true, active: true, clientId: true,
  role: { select: { id: true, name: true, side: true, isAdmin: true, allOffers: true } },
  campaigns: { select: { campaignId: true } },
} as const;

class BadUser extends Error {}

/** Role, client and offers must fit together: a client user only gets their own company's offers. */
async function placement(roleId: string, clientId: string | null, campaignIds: string[]) {
  const role = await prisma.accessRole.findUnique({ where: { id: roleId } });
  if (!role) throw new BadUser("Unknown role");
  if (role.side === "CLIENT" && !(clientId && (await prisma.client.findUnique({ where: { id: clientId } })))) throw new BadUser("Choose the client this user belongs to");
  const client = role.side === "CLIENT" ? clientId : null;
  const ids = role.isAdmin || (role.side === "INTERNAL" && role.allOffers) ? [] : [...new Set(campaignIds)];
  const found = await prisma.campaign.count({ where: { id: { in: ids }, ...(client ? { clientId: client } : {}) } });
  if (found !== ids.length) throw new BadUser(client ? "Those offers don't all belong to this client" : "Unknown offer");
  return { roleId, clientId: client, campaignIds: ids };
}

usersRouter.get("/", async (_req, res) => {
  res.json(await prisma.user.findMany({ select: publicFields, orderBy: { createdAt: "asc" } }));
});

const createBody = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  name: z.string().trim().min(1, "Enter a name"),
  password: z.string().min(10, "Password needs at least 10 characters"),
  roleId: z.string(),
  clientId: z.string().nullish(),
  campaignIds: z.array(z.string()).default([]),
});

usersRouter.post("/", async (req, res) => {
  const parsed = createBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join("; ") });
  const { email, name, password, roleId, clientId, campaignIds } = parsed.data;
  try {
    if (await prisma.user.findUnique({ where: { email } })) return res.status(409).json({ error: "A user with that email exists" });
    const p = await placement(roleId, clientId ?? null, campaignIds);
    res.status(201).json(await prisma.user.create({
      data: {
        email, name, roleId: p.roleId, clientId: p.clientId, passwordHash: await bcrypt.hash(password, 10),
        campaigns: { create: p.campaignIds.map((campaignId) => ({ campaignId })) },
      },
      select: publicFields,
    }));
  } catch (e) {
    if (e instanceof BadUser) return res.status(400).json({ error: e.message });
    throw e;
  }
});

const updateBody = z.object({
  name: z.string().trim().min(1, "Enter a name").optional(),
  active: z.boolean().optional(),
  password: z.string().min(10, "Password needs at least 10 characters").optional(),
  roleId: z.string().optional(),
  clientId: z.string().nullish(),
  campaignIds: z.array(z.string()).optional(),
});

usersRouter.patch("/:id", async (req, res) => {
  const parsed = updateBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join("; ") });
  const { name, active, password, roleId, clientId, campaignIds } = parsed.data;
  const id = req.params.id;
  const current = await prisma.user.findUnique({ where: { id }, select: publicFields });
  if (!current) return res.status(404).json({ error: "User not found" });
  try {
    const moves = roleId !== undefined || clientId !== undefined || campaignIds !== undefined;
    const p = moves
      ? await placement(roleId ?? current.role.id, clientId === undefined ? current.clientId : clientId, campaignIds ?? current.campaigns.map((c) => c.campaignId))
      : null;
    const passwordHash = password ? await bcrypt.hash(password, 10) : undefined;
    res.json(await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(7001)`; // one user change at a time, so two admins can't remove each other
      if (p) {
        await tx.campaignAssignment.deleteMany({ where: { userId: id } });
        await tx.campaignAssignment.createMany({ data: p.campaignIds.map((campaignId) => ({ userId: id, campaignId })) });
      }
      const user = await tx.user.update({
        where: { id }, data: { name, active, passwordHash, ...(p ? { roleId: p.roleId, clientId: p.clientId } : {}) }, select: publicFields,
      });
      if (!(await tx.user.count({ where: { active: true, role: { isAdmin: true } } }))) throw new BadUser("This is the last active admin. Make someone else an admin first");
      return user;
    }));
  } catch (e) {
    if (e instanceof BadUser) return res.status(400).json({ error: e.message });
    throw e;
  }
});
