import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAdmin, requireAuth } from "../middleware/auth.js";
import { accessOf, PAGES, roleProblem, TOOLS } from "../lib/access.js";

/** What each role may see and do. Admins only. */
export const rolesRouter = Router();
rolesRouter.use(requireAuth, requireAdmin);

rolesRouter.get("/", async (_req, res) => {
  const roles = await prisma.accessRole.findMany({ include: { _count: { select: { users: true } } }, orderBy: [{ isAdmin: "desc" }, { side: "asc" }, { name: "asc" }] });
  res.json(roles.map(({ _count, ...r }) => ({ ...accessOf(r), users: _count.users })));
});

const fields = z.object({
  name: z.string().trim().min(1).max(60),
  allOffers: z.boolean(),
  permissions: z.array(z.enum([...PAGES, ...TOOLS])),
  metrics: z.array(z.string()).max(30),
});

const nameTaken = (name: string, exceptId?: string) =>
  prisma.accessRole.findFirst({ where: { name: { equals: name, mode: "insensitive" }, id: { not: exceptId } } });

rolesRouter.post("/", async (req, res) => {
  const parsed = fields.extend({ side: z.enum(["INTERNAL", "CLIENT"]) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Name, type, screens and metrics are required" });
  const data = { ...parsed.data, allOffers: parsed.data.side === "INTERNAL" && parsed.data.allOffers };
  const problem = roleProblem(data);
  if (problem) return res.status(400).json({ error: problem });
  if (await nameTaken(data.name)) return res.status(409).json({ error: "A role with that name exists" });
  res.status(201).json({ ...accessOf(await prisma.accessRole.create({ data })), users: 0 });
});

/** The type (Appexcel or client) is fixed once created, so a client role can't turn into a staff one. */
rolesRouter.put("/:id", async (req, res) => {
  const parsed = fields.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Name, screens and metrics are required" });
  const role = await prisma.accessRole.findUnique({ where: { id: req.params.id }, include: { _count: { select: { users: true } } } });
  if (!role) return res.status(404).json({ error: "Role not found" });
  if (role.isAdmin) return res.status(400).json({ error: "The Admin role always has full access" });
  const data = { ...parsed.data, allOffers: role.side === "INTERNAL" && parsed.data.allOffers };
  const problem = roleProblem({ ...data, side: role.side });
  if (problem) return res.status(400).json({ error: problem });
  if (await nameTaken(data.name, role.id)) return res.status(409).json({ error: "A role with that name exists" });
  res.json({ ...accessOf(await prisma.accessRole.update({ where: { id: role.id }, data })), users: role._count.users });
});

rolesRouter.delete("/:id", async (req, res) => {
  const role = await prisma.accessRole.findUnique({ where: { id: req.params.id }, include: { _count: { select: { users: true } } } });
  if (!role) return res.status(404).json({ error: "Role not found" });
  if (role.isAdmin) return res.status(400).json({ error: "The Admin role can't be deleted" });
  if (role._count.users) return res.status(409).json({ error: `${role._count.users} user(s) have this role. Move them to another role first` });
  await prisma.accessRole.delete({ where: { id: role.id } });
  res.json({ ok: true });
});
