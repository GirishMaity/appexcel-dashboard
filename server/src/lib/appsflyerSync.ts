import { prisma } from "../db.js";
import { csvRecords } from "./csv.js";
import { countEvents, recomputeDaily, storeEvents, type RawEvent } from "./appsflyer.js";

/**
 * AppsFlyer Pull API (raw data) sync: installs and in-app events reports for an
 * offer's app, counted with the same code as the CSV upload. Only five columns
 * are kept; the response body (with device-level data) is discarded.
 */
const BASE = "https://hq1.appsflyer.com/api/raw-data/export/app";
const REPORTS = {
  installs: { path: "installs_report/v5", dailyQuota: 24 },
  events: { path: "in_app_events_report/v5", dailyQuota: 12 },
} as const;
export type ReportKind = keyof typeof REPORTS;
const MAX_ROWS = 1_000_000;
const COLUMNS = { t: "Event Time", e: "Event Name", m: "Media Source", s: "Site ID", a: "App ID" } as const;

export const tokenConfigured = () => !!process.env.APPSFLYER_API_TOKEN;

class SyncError extends Error {}

/** Turn an AppsFlyer error response into a short message (the token is never included). */
async function describe(res: Response) {
  const body = await res.text().catch(() => "");
  let msg = "";
  try { msg = JSON.parse(body).message ?? ""; } catch { /* 404 returns an HTML page */ }
  if (res.status === 401) return `AppsFlyer rejected the token (401)${msg ? `: ${msg}` : ""}`;
  if (res.status === 404) return "AppsFlyer: app not found, or the token has no access to it (404)";
  return `AppsFlyer ${res.status}${msg ? `: ${msg}` : ""}`;
}

async function fetchReport(appId: string, kind: ReportKind, from: string, to: string, timezone: string | null) {
  const token = process.env.APPSFLYER_API_TOKEN;
  if (!token) throw new SyncError("APPSFLYER_API_TOKEN is not set in server/.env");
  const q = new URLSearchParams({ from, to, maximum_rows: String(MAX_ROWS) });
  if (timezone) q.set("timezone", timezone);
  const res = await fetch(`${BASE}/${encodeURIComponent(appId)}/${REPORTS[kind].path}?${q}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "text/csv" },
    signal: AbortSignal.timeout(10 * 60_000),
  });
  if (!res.ok) throw new SyncError(await describe(res));

  const it = csvRecords(await res.text());
  const header = it.next().value;
  if (!header) return [] as RawEvent[]; // no data for the range
  const idx = Object.fromEntries(Object.entries(COLUMNS).map(([k, c]) => [k, header.indexOf(c)])) as Record<keyof RawEvent, number>;
  const missing = (["t", "e", "m", "a"] as const).filter((k) => idx[k] < 0).map((k) => COLUMNS[k]);
  if (missing.length) throw new SyncError(`Unexpected AppsFlyer response: missing ${missing.join(", ")}`);
  const rows: RawEvent[] = [];
  for (const r of it) rows.push({ t: r[idx.t] ?? "", e: r[idx.e] ?? "", m: r[idx.m] ?? "", s: idx.s >= 0 ? r[idx.s] ?? "" : "", a: r[idx.a] ?? "" });
  if (rows.length >= MAX_ROWS) throw new SyncError(`Hit AppsFlyer's ${MAX_ROWS.toLocaleString()} row limit; sync a shorter date range`);
  return rows;
}

/** Pulls today (UTC day, as AppsFlyer counts quotas) for this app and report. */
async function pullsToday(appId: string, kind: ReportKind) {
  const start = new Date(); start.setUTCHours(0, 0, 0, 0);
  return prisma.syncRun.count({ where: { report: kind, startedAt: { gte: start }, campaign: { afAppId: appId } } });
}

export interface ReportResult { report: ReportKind; ok: boolean; rows?: number; error?: string; events?: Record<string, number> }

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Sync one offer for a date range (inclusive, in the offer's timezone).
 * Each report replaces that kind of count for the range, then the offer's
 * daily numbers are rebuilt once.
 */
export async function syncOffer(
  campaignId: string, from: string, to: string,
  trigger: "manual" | "schedule" = "manual",
  kinds: ReportKind[] = ["installs", "events"],
): Promise<ReportResult[]> {
  if (!DATE.test(from) || !DATE.test(to) || from > to) throw new SyncError("Invalid date range");
  const offer = await prisma.campaign.findUnique({ where: { id: campaignId } });
  if (!offer) throw new SyncError("Unknown offer");
  if (!offer.afAppId) throw new SyncError("Set the offer's AppsFlyer app ID first");
  const lookback = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
  if (from < lookback) throw new SyncError(`AppsFlyer only keeps 90 days of raw data (from ${lookback})`);

  const results: ReportResult[] = [];
  let changed = false;
  for (const kind of kinds) {
    if ((await pullsToday(offer.afAppId, kind)) >= REPORTS[kind].dailyQuota) {
      results.push({ report: kind, ok: false, error: `Daily AppsFlyer quota for ${kind} (${REPORTS[kind].dailyQuota}) already used for this app` });
      continue;
    }
    const run = await prisma.syncRun.create({
      data: { campaignId, report: kind, trigger, from: new Date(`${from}T00:00:00Z`), to: new Date(`${to}T00:00:00Z`) },
    });
    try {
      const rows = await fetchReport(offer.afAppId, kind, from, to, offer.afTimezone);
      // Installs reports only hold "install"; anything else is ignored so kinds never mix.
      const wanted = rows.filter((r) => (kind === "installs") === (r.e === "install"));
      const { counts, appIds, skipped } = countEvents(wanted);
      const other = [...appIds].find((a) => a !== offer.afAppId);
      if (other) throw new SyncError(`Response contains app ${other}`);
      await storeEvents(campaignId, counts, from, to, { installs: kind === "installs", events: kind === "events" });
      changed = true;
      const events: Record<string, number> = {};
      for (const c of counts) events[c.eventName] = (events[c.eventName] ?? 0) + c.count;
      await prisma.syncRun.update({ where: { id: run.id }, data: { ok: true, rows: wanted.length - skipped, finishedAt: new Date() } });
      results.push({ report: kind, ok: true, rows: wanted.length - skipped, events });
    } catch (e) {
      const error = e instanceof SyncError ? e.message : `Sync failed: ${(e as Error).message}`;
      await prisma.syncRun.update({ where: { id: run.id }, data: { ok: false, error, finishedAt: new Date() } });
      results.push({ report: kind, ok: false, error });
    }
  }
  if (changed) await recomputeDaily(campaignId, from, to);
  return results;
}

export { SyncError };

/** Today's date in a timezone, as yyyy-mm-dd. */
function today(timezone: string | null) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone ?? "UTC" }).format(new Date());
}
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * Sync every offer with an app ID for the last N complete days
 * (APPSFLYER_SYNC_DAYS, default 7), re-pulled so late events are picked up.
 * Uses 1 installs and 1 events pull per app per day. Returns how many reports failed.
 */
export async function runDailySync() {
  const days = Math.min(90, Math.max(1, Number(process.env.APPSFLYER_SYNC_DAYS ?? 7)));
  const start = new Date(); start.setUTCHours(0, 0, 0, 0);
  const offers = await prisma.campaign.findMany({ where: { afAppId: { not: null } } });
  let failed = 0;
  for (const o of offers) {
    // Skip offers already synced by the scheduler today (survives restarts).
    if (await prisma.syncRun.count({ where: { campaignId: o.id, trigger: "schedule", startedAt: { gte: start } } })) continue;
    const to = addDays(today(o.afTimezone), -1);
    const res = await syncOffer(o.id, addDays(to, -(days - 1)), to, "schedule").catch((e): ReportResult[] => [{ report: "installs", ok: false, error: (e as Error).message }]);
    failed += res.filter((r) => !r.ok).length;
    console.log(`AppsFlyer sync ${o.name}:`, res.map((r) => (r.ok ? `${r.report} ${r.rows} rows` : `${r.report} failed: ${r.error}`)).join("; "));
  }
  return failed;
}

/**
 * Runs the daily sync inside the server, once a day after APPSFLYER_SYNC_HOUR_UTC (default 1).
 * On Cloud Run idle servers are paused, so APPSFLYER_SYNC=external turns this off and
 * a scheduled job runs sync.ts instead.
 */
export function startScheduler() {
  const mode = process.env.APPSFLYER_SYNC;
  if (!tokenConfigured()) { console.log("AppsFlyer sync: no APPSFLYER_API_TOKEN, scheduler off"); return; }
  if (mode === "off" || mode === "external") { console.log(`AppsFlyer sync: not run by this server (APPSFLYER_SYNC=${mode})`); return; }
  const hour = Number(process.env.APPSFLYER_SYNC_HOUR_UTC ?? 1);
  let running = false;

  const tick = async () => {
    if (running || new Date().getUTCHours() < hour) return;
    running = true;
    try { await runDailySync(); }
    catch (e) { console.error("AppsFlyer sync error:", (e as Error).message); }
    finally { running = false; }
  };
  setInterval(tick, 10 * 60_000);
  setTimeout(tick, 30_000);
  console.log(`AppsFlyer sync: daily after ${hour}:00 UTC`);
}
