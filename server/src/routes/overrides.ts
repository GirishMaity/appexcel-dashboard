import { Router } from "express";
import { z } from "zod";
import { Prisma, StatField } from "@prisma/client";
import { prisma } from "../db.js";
import { requireAuth, requireSupervisor } from "../middleware/auth.js";

/** Supervisor corrections to fetched numbers. Clients only ever see the result. */
export const overridesRouter = Router();
overridesRouter.use(requireAuth, requireSupervisor);

const COUNT_FIELDS: StatField[] = ["clicks", "installs", "actions"];
const params = z.object({ dailyStatId: z.string().min(1), field: z.nativeEnum(StatField) });

/** The value currently shown for this field (override if any, else fetched). */
async function effectiveValue(tx: Prisma.TransactionClient, dailyStatId: string, field: StatField) {
  const o = await tx.statOverride.findUnique({ where: { dailyStatId_field: { dailyStatId, field } } });
  if (o) return o.value;
  const d = await tx.dailyStat.findUnique({ where: { id: dailyStatId } });
  return d ? new Prisma.Decimal(d[field]) : null;
}

const setBody = z.object({
  value: z.number().finite().min(0),
  note: z.string().trim().max(500).optional(),
});

overridesRouter.put("/:dailyStatId/:field", async (req, res) => {
  const p = params.safeParse(req.params);
  const b = setBody.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: "Unknown row or field" });
  if (!b.success) return res.status(400).json({ error: "Value must be a number ≥ 0" });
  const { dailyStatId, field } = p.data;
  const { value, note } = b.data;
  if (COUNT_FIELDS.includes(field) && !Number.isInteger(value)) {
    return res.status(400).json({ error: `${field} must be a whole number` });
  }

  const result = await prisma.$transaction(async (tx) => {
    const old = await effectiveValue(tx, dailyStatId, field);
    if (old === null) return null;
    const data = { value, note: note || null, updatedById: req.user!.id };
    const o = await tx.statOverride.upsert({
      where: { dailyStatId_field: { dailyStatId, field } },
      update: data,
      create: { dailyStatId, field, ...data },
    });
    await tx.statEditLog.create({
      data: { dailyStatId, field, oldValue: old, newValue: value, note: note || null, userId: req.user!.id },
    });
    return o;
  });
  if (!result) return res.status(404).json({ error: "Row not found" });
  res.json({ dailyStatId, field, value: Number(result.value) });
});

/** Remove the override: the fetched value is shown again. */
overridesRouter.delete("/:dailyStatId/:field", async (req, res) => {
  const p = params.safeParse(req.params);
  if (!p.success) return res.status(400).json({ error: "Unknown row or field" });
  const { dailyStatId, field } = p.data;
  const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 500) || null : null;

  const removed = await prisma.$transaction(async (tx) => {
    const o = await tx.statOverride.findUnique({ where: { dailyStatId_field: { dailyStatId, field } } });
    if (!o) return false;
    await tx.statOverride.delete({ where: { dailyStatId_field: { dailyStatId, field } } });
    await tx.statEditLog.create({
      data: { dailyStatId, field, oldValue: o.value, newValue: null, note, userId: req.user!.id },
    });
    return true;
  });
  if (!removed) return res.status(404).json({ error: "No override on this field" });
  res.json({ ok: true });
});

/** Edit history for one row, newest first. */
overridesRouter.get("/:dailyStatId/history", async (req, res) => {
  const log = await prisma.statEditLog.findMany({
    where: { dailyStatId: req.params.dailyStatId },
    orderBy: { createdAt: "desc" },
    include: { user: { select: { name: true } } },
  });
  res.json(
    log.map((l) => ({
      id: l.id, field: l.field, note: l.note, at: l.createdAt, by: l.user.name,
      oldValue: l.oldValue == null ? null : Number(l.oldValue),
      newValue: l.newValue == null ? null : Number(l.newValue),
    })),
  );
});
