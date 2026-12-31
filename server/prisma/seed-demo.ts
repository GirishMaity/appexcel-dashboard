import "dotenv/config";
import bcrypt from "bcryptjs";
import { prisma } from "../src/db.js";
import { recomputeDaily } from "../src/lib/appsflyer.js";

/**
 * Made-up data and test logins for a staging site. Everything here is invented.
 * Only runs on an empty database, so it can't mix with real data.
 * Needs DEMO_ADMIN_PASSWORD, DEMO_MANAGER_PASSWORD and DEMO_CLIENT_PASSWORD.
 */
const DAYS = 60;
const PUBLISHERS = ["Northwind Ads", "BlueKite Media", "PixelReach", "Orbit Mobile"];
const OFFERS = [
  { client: "Sample Bank", name: "Sample Bank iOS", payoutEvent: "account_opened", revenueRate: 6, costRate: 4.2, installs: 90, events: { registration: 0.55, account_opened: 0.28, first_deposit: 0.12 } },
  { client: "Sample Bank", name: "Sample Bank Android", payoutEvent: "install", revenueRate: 1.1, costRate: 0.75, installs: 160, events: { registration: 0.42, account_opened: 0.19, first_deposit: 0.07 } },
  { client: "Sample Foods", name: "Sample Foods Android", payoutEvent: "first_order", revenueRate: 3.5, costRate: 2.4, installs: 120, events: { registration: 0.6, first_order: 0.24, second_order: 0.1 } },
];

// Fixed seed, so every run gives the same numbers.
let state = 20261231;
const random = () => ((state = (state * 48271) % 2147483647) / 2147483647);
const about = (n: number) => Math.round(n * (0.75 + random() * 0.5));

async function main() {
  const passwords = Object.fromEntries(["ADMIN", "MANAGER", "CLIENT"].map((k) => {
    const v = process.env[`DEMO_${k}_PASSWORD`];
    if (!v || v.length < 10) throw new Error(`DEMO_${k}_PASSWORD must be set (10+ characters)`);
    return [k, v];
  }));
  if ((await prisma.user.count()) || (await prisma.campaign.count())) throw new Error("Database is not empty; nothing was changed");

  const sources = await Promise.all(PUBLISHERS.map((name) => prisma.source.create({ data: { name, kind: "API" } })));
  await prisma.source.create({ data: { name: "Manual upload", kind: "UPLOAD" } });
  const today = Date.parse(new Date().toISOString().slice(0, 10));
  const offers = [];
  for (const o of OFFERS) {
    const client = await prisma.client.upsert({ where: { name: o.client }, update: {}, create: { name: o.client } });
    const offer = await prisma.campaign.create({ data: { clientId: client.id, name: o.name, payoutEvent: o.payoutEvent, revenueRate: o.revenueRate, costRate: o.costRate } });
    offers.push(offer);
    const events = [], clicks = [];
    for (let d = DAYS; d >= 0; d--) {
      const date = new Date(today - d * 86_400_000);
      const growth = 1 + (DAYS - d) / 150;
      for (const [i, s] of sources.entries()) {
        let dayInstalls = 0;
        for (const siteId of ["site-101", "site-204"]) {
          const installs = about((o.installs * growth) / (i + 1.5) / 2);
          dayInstalls += installs;
          events.push({ date, campaignId: offer.id, sourceId: s.id, siteId, eventName: "install", count: installs });
          for (const [eventName, share] of Object.entries(o.events)) events.push({ date, campaignId: offer.id, sourceId: s.id, siteId, eventName, count: Math.min(installs, about(installs * share)) });
        }
        clicks.push({ date, campaignId: offer.id, sourceId: s.id, clicks: about(dayInstalls * 22) });
      }
    }
    await prisma.eventStat.createMany({ data: events });
    await prisma.dailyStat.createMany({ data: clicks });
    await recomputeDaily(offer.id);
  }

  const user = async (key: string, name: string, roleId: string, extra = {}) =>
    prisma.user.create({ data: { email: `${key.toLowerCase()}@staging.test`, name, roleId, passwordHash: await bcrypt.hash(passwords[key], 10), ...extra } });
  await user("ADMIN", "Test Admin", "role_admin");
  await user("MANAGER", "Test Manager", "role_manager");
  const bank = offers.filter((o) => o.clientId === offers[0].clientId);
  await user("CLIENT", "Test Client", "role_client", { clientId: offers[0].clientId, campaigns: { create: bank.map((o) => ({ campaignId: o.id })) } });
  console.log(`Demo data ready: ${offers.length} offers, ${DAYS + 1} days, 3 logins`);
}

main().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => prisma.$disconnect());
