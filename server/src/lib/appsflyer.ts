import { Prisma } from "@prisma/client";
import { prisma } from "../db.js";

/**
 * AppsFlyer raw reports (installs, in-app events) -> per-event daily counts.
 *
 * Only these five columns are ever read. The browser strips everything else
 * (IP, IDFA, customer ids...) before upload, and the Pull API sync will do the
 * same server-side, so device-level data is never stored.
 */
export interface RawEvent {
  /** "Event Time", already in the report's timezone: "2026-11-05 13:22:11". */
  t: string;
  /** "Event Name" ("install" in the installs report). */
  e: string;
  /** "Media Source" = publisher. */
  m: string;
  /** "Site ID" = sub-publisher. */
  s?: string;
  /** "App ID". */
  a: string;
}

export const INSTALL = "install";

export interface EventCount { date: string; mediaSource: string; siteId: string; eventName: string; count: number }

export function countEvents(rows: RawEvent[]) {
  const counts = new Map<string, EventCount>();
  const appIds = new Set<string>();
  let skipped = 0;
  let from = "", to = "";
  for (const r of rows) {
    const date = r.t?.slice(0, 10);
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !r.e) { skipped++; continue; }
    if (r.a) appIds.add(r.a);
    const mediaSource = r.m?.trim() || "organic";
    const siteId = r.s?.trim() ?? "";
    const key = `${date}\u0000${mediaSource}\u0000${siteId}\u0000${r.e}`;
    const c = counts.get(key);
    if (c) c.count++;
    else counts.set(key, { date, mediaSource, siteId, eventName: r.e, count: 1 });
    if (!from || date < from) from = date;
    if (!to || date > to) to = date;
  }
  return { counts: [...counts.values()], appIds, skipped, from, to };
}

/**
 * Replace the offer's counts for the file's date range. An installs report
 * replaces installs only and an events report replaces events only, so the two
 * reports can be imported in either order and re-imported safely.
 */
export async function storeEvents(
  campaignId: string, counts: EventCount[], from: string, to: string,
  /** Which kinds this data replaces. Defaults to the kinds present; API pulls pass it so an empty day clears. */
  replace?: { installs: boolean; events: boolean },
) {
  const hasInstalls = replace?.installs ?? counts.some((c) => c.eventName === INSTALL);
  const hasEvents = replace?.events ?? counts.some((c) => c.eventName !== INSTALL);
  if (!hasInstalls && !hasEvents) return { publishers: 0 };

  const sourceIds = new Map<string, string>();
  for (const name of new Set(counts.map((c) => c.mediaSource))) {
    const s = await prisma.source.upsert({ where: { name }, update: {}, create: { name, kind: "API" } });
    sourceIds.set(name, s.id);
  }

  const range = { gte: new Date(`${from}T00:00:00Z`), lte: new Date(`${to}T00:00:00Z`) };
  const kinds: Prisma.EventStatWhereInput[] = [];
  if (hasInstalls) kinds.push({ eventName: INSTALL });
  if (hasEvents) kinds.push({ eventName: { not: INSTALL } });

  await prisma.$transaction(async (tx) => {
    await tx.eventStat.deleteMany({ where: { campaignId, date: range, OR: kinds } });
    const CHUNK = 5000;
    for (let i = 0; i < counts.length; i += CHUNK) {
      await tx.eventStat.createMany({
        data: counts.slice(i, i + CHUNK).map((c) => ({
          date: new Date(`${c.date}T00:00:00Z`),
          campaignId,
          sourceId: sourceIds.get(c.mediaSource)!,
          siteId: c.siteId,
          eventName: c.eventName,
          count: c.count,
        })),
      });
    }
  }, { timeout: 60_000 });
  return { publishers: sourceIds.size };
}

/**
 * Rebuild the offer's DailyStat rows (date x publisher) from EventStat:
 * installs = install count, actions = payout-event count,
 * revenue = actions x revenueRate, spend = actions x costRate.
 * Clicks are left alone. Admin overrides live in StatOverride and still apply.
 */
export async function recomputeDaily(campaignId: string, from = "1900-01-01", to = "2999-12-31") {
  await prisma.$transaction([
    // Publisher-days that no longer have any events drop to zero.
    prisma.$executeRaw`
      UPDATE "DailyStat" d SET "installs" = 0, "actions" = 0, "spend" = 0, "revenue" = 0, "updatedAt" = now()
      WHERE d."campaignId" = ${campaignId}
        AND d."date" BETWEEN ${from}::date AND ${to}::date
        AND d."sourceId" IN (SELECT DISTINCT "sourceId" FROM "EventStat" WHERE "campaignId" = ${campaignId})
        AND NOT EXISTS (SELECT 1 FROM "EventStat" e
                        WHERE e."campaignId" = d."campaignId" AND e."date" = d."date" AND e."sourceId" = d."sourceId")`,
    prisma.$executeRaw`
      INSERT INTO "DailyStat" ("id", "date", "campaignId", "sourceId", "installs", "actions", "spend", "revenue", "updatedAt")
      SELECT gen_random_uuid()::text, a."date", c."id", a."sourceId", a."installs", a."conv",
             a."conv" * c."costRate", a."conv" * c."revenueRate", now()
      FROM (
        SELECT e."date", e."sourceId",
               COALESCE(SUM(e."count") FILTER (WHERE e."eventName" = ${INSTALL}), 0) AS "installs",
               COALESCE(SUM(e."count") FILTER (WHERE e."eventName" = c2."payoutEvent"), 0) AS "conv"
        FROM "EventStat" e JOIN "Campaign" c2 ON c2."id" = e."campaignId"
        WHERE e."campaignId" = ${campaignId} AND e."date" BETWEEN ${from}::date AND ${to}::date
        GROUP BY e."date", e."sourceId"
      ) a
      JOIN "Campaign" c ON c."id" = ${campaignId}
      ON CONFLICT ("date", "campaignId", "sourceId") DO UPDATE SET
        "installs" = EXCLUDED."installs", "actions" = EXCLUDED."actions",
        "spend" = EXCLUDED."spend", "revenue" = EXCLUDED."revenue", "updatedAt" = now()`,
  ]);
}
