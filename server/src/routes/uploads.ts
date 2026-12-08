import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { requireAuth, requireSupervisor } from "../middleware/auth.js";
import { aggregate, mapRows, STANDARD_FIELDS, type Mapping } from "../lib/importRows.js";

export const uploadsRouter = Router();

const METRIC_FIELDS = { clicks: 1, installs: 1, actions: 1, spend: 1, revenue: 1 } as const;
uploadsRouter.use(requireAuth, requireSupervisor);

const mappingSchema = z
  .object(Object.fromEntries(STANDARD_FIELDS.map((f) => [f, z.string().min(1).optional()])) as Record<string, z.ZodOptional<z.ZodString>>)
  .refine((m) => m.date && m.campaign, "Date and campaign columns must be mapped");

uploadsRouter.get("/mappings", async (_req, res) => {
  res.json(await prisma.columnMapping.findMany({ orderBy: { createdAt: "desc" } }));
});

uploadsRouter.get("/", async (_req, res) => {
  res.json(
    await prisma.upload.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { mapping: { select: { name: true } } },
    }),
  );
});

const importBody = z.object({
  fileName: z.string().min(1),
  clientId: z.string().min(1),
  /** Used for rows with no mapped/blank source column. */
  defaultSourceId: z.string().min(1),
  mapping: mappingSchema,
  saveMappingAs: z.string().trim().min(1).optional(),
  rows: z.array(z.record(z.string(), z.unknown())).min(1).max(200_000),
});

uploadsRouter.post("/import", async (req, res) => {
  const parsed = importBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join("; ") });
  const { fileName, clientId, defaultSourceId, saveMappingAs, rows } = parsed.data;
  const mapping = parsed.data.mapping as Mapping;

  const [client, defaultSource] = await Promise.all([
    prisma.client.findUnique({ where: { id: clientId } }),
    prisma.source.findUnique({ where: { id: defaultSourceId } }),
  ]);
  if (!client) return res.status(400).json({ error: "Unknown client" });
  if (!defaultSource) return res.status(400).json({ error: "Unknown source" });

  const { ok, errors } = mapRows(rows, mapping);
  if (ok.length === 0) {
    return res.status(422).json({ error: "No valid rows to import", errors: errors.slice(0, 50), errorCount: errors.length });
  }
  const merged = aggregate(ok);

  const mappingRow = saveMappingAs
    ? await prisma.columnMapping.upsert({
        where: { name: saveMappingAs },
        update: { mapping },
        create: { name: saveMappingAs, mapping },
      })
    : null;

  // Resolve campaigns and sources by name, creating new ones as needed.
  const campaignIds = new Map<string, string>();
  for (const name of new Set(merged.map((r) => r.campaign))) {
    const c = await prisma.campaign.upsert({
      where: { clientId_name: { clientId, name } },
      update: {},
      create: { clientId, name },
    });
    campaignIds.set(name, c.id);
  }
  const sourceIds = new Map<string, string>();
  for (const name of new Set(merged.map((r) => r.source).filter((s): s is string => !!s))) {
    const s = await prisma.source.upsert({ where: { name }, update: {}, create: { name, kind: "UPLOAD" } });
    sourceIds.set(name, s.id);
  }

  const upload = await prisma.upload.create({
    data: { fileName, uploadedBy: req.user!.id, mappingId: mappingRow?.id, rowCount: merged.length, errorCount: errors.length },
  });

  // Re-importing the same day/campaign/source replaces the earlier numbers.
  const CHUNK = 500;
  for (let i = 0; i < merged.length; i += CHUNK) {
    await prisma.$transaction(
      merged.slice(i, i + CHUNK).map((r) => {
        const values = {
          clicks: Math.round(r.clicks), installs: Math.round(r.installs), actions: Math.round(r.actions),
          spend: r.spend, revenue: r.revenue, uploadId: upload.id, syncRunId: null,
        };
        const key = {
          date: new Date(`${r.date}T00:00:00Z`),
          campaignId: campaignIds.get(r.campaign)!,
          sourceId: r.source ? sourceIds.get(r.source)! : defaultSourceId,
        };
        // On re-import, only overwrite metrics this file actually has a column for.
        const update = Object.fromEntries(
          Object.entries(values).filter(([k]) => !(k in METRIC_FIELDS) || mapping[k as keyof Mapping]),
        );
        return prisma.dailyStat.upsert({
          where: { date_campaignId_sourceId: key },
          update,
          create: { ...key, ...values },
        });
      }),
    );
  }

  res.status(201).json({
    uploadId: upload.id,
    imported: merged.length,
    campaigns: campaignIds.size,
    errorCount: errors.length,
    errors: errors.slice(0, 50),
  });
});
