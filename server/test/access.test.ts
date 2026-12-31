/**
 * Access rules end to end, against a throwaway database.
 * Run with: npm test (needs the "appexcel_test" database, see README). It wipes that database's rows.
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { leakedMoney, roleProblem } from "../src/lib/access.js";

process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgresql://appexcel:appexcel@localhost:5432/appexcel_test";
if (!/_test(\?|$)/.test(process.env.DATABASE_URL)) throw new Error("Refusing to run: the test database name must end in _test");
process.env.JWT_SECRET = "test-only";

const { app } = await import("../src/app.js");
const { prisma } = await import("../src/db.js");
const { signSession } = await import("../src/middleware/auth.js");

let server: Server;
const ids: Record<string, string> = {};

async function call(who: string, path: string, method = "GET", body?: unknown) {
  const { port } = server.address() as AddressInfo;
  const res = await fetch(`http://127.0.0.1:${port}/api${path}`, {
    method, headers: { "Content-Type": "application/json", Cookie: `__session=${signSession(ids[who])}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}
const RANGE = "from=2026-11-01&to=2026-11-30";

before(async () => {
  await prisma.$executeRawUnsafe('TRUNCATE "User", "Client", "Campaign", "Source", "SavedReport" CASCADE');
  await prisma.accessRole.deleteMany({ where: { id: { notIn: ["role_admin", "role_manager", "role_analyst", "role_client"] } } });
  const [a, b] = await Promise.all(["Acme", "Borealis"].map((name) => prisma.client.create({ data: { name } })));
  const [a1, a2, b1] = await Promise.all([[a.id, "Acme iOS"], [a.id, "Acme Android"], [b.id, "Borealis iOS"]]
    .map(([clientId, name]) => prisma.campaign.create({ data: { clientId, name, payoutEvent: "signup", revenueRate: 2, costRate: 1 } })));
  const src = await prisma.source.create({ data: { name: "Pub 1", kind: "UPLOAD" } });
  for (const [c, n] of [[a1, 100], [a2, 10], [b1, 1000]] as const) {
    for (const d of ["2026-11-02", "2026-11-03"]) {
      const row = await prisma.dailyStat.create({ data: { date: new Date(d), campaignId: c.id, sourceId: src.id, clicks: n * 10, installs: n, actions: n / 10, spend: n, revenue: n * 2 } });
      if (c === a1) ids.row = row.id;
    }
    await prisma.eventStat.createMany({ data: ["install", "signup", "open"].map((eventName) => ({ date: new Date("2026-11-02"), campaignId: c.id, sourceId: src.id, eventName, count: 5 })) });
  }
  Object.assign(ids, { acme: a.id, borealis: b.id, a1: a1.id, a2: a2.id, b1: b1.id });
  const user = (key: string, roleId: string, extra = {}) =>
    prisma.user.create({ data: { email: `${key}@test.local`, name: key, passwordHash: "x", roleId, ...extra } }).then((u) => { ids[key] = u.id; });
  await user("admin", "role_admin");
  await user("manager", "role_manager");
  await user("analyst", "role_analyst", { campaigns: { create: [{ campaignId: b1.id }] } });
  await user("client", "role_client", { clientId: a.id, campaigns: { create: [{ campaignId: a1.id }] } });
  server = app.listen(0);
});
after(async () => { server?.close(); await prisma.$disconnect(); });

test("money that could be worked out counts as leaked", () => {
  assert.deepEqual(leakedMoney(["revenue", "cost"]), ["profit", "margin"]);
  assert.deepEqual(leakedMoney(["ecpi", "installs"]), ["revenue"]);
  assert.deepEqual(leakedMoney(["cpa", "cpi", "installs"]), ["spend"]);
  assert.deepEqual(leakedMoney(["cost", "installs"]), []);
  assert.deepEqual(leakedMoney(["revenue", "conversions", "installs", "clicks", "cvr", "cr", "ecpi", "ecpa"]), []);
});

test("role rules", () => {
  const base = { side: "CLIENT" as const, allOffers: false, permissions: ["overview"], metrics: ["installs"] };
  assert.equal(roleProblem(base), null);
  for (const m of ["cost", "profit", "margin", "revenue"]) assert.match(roleProblem({ ...base, metrics: [m] })!, /can't be given/);
  assert.match(roleProblem({ ...base, permissions: ["overview", "upload"] })!, /view only/);
  assert.match(roleProblem({ ...base, side: "INTERNAL", permissions: ["overview", "upload"] })!, /all offers/);
  assert.match(roleProblem({ ...base, side: "INTERNAL", allOffers: true, permissions: ["daily", "corrections"] })!, /Corrections need/);
});

test("the four starting roles are valid", async () => {
  for (const r of await prisma.accessRole.findMany({ where: { isAdmin: false } })) assert.equal(roleProblem(r), null, r.name);
});

test("each role gets only its own metrics and offers", async () => {
  const admin = (await call("admin", `/stats/report?${RANGE}&groupBy=offer`)).body;
  assert.equal(admin.rows.length, 3);
  assert.equal(admin.totals.profit, 2220);

  const analyst = (await call("analyst", `/stats/report?${RANGE}&groupBy=offer`)).body;
  assert.deepEqual(analyst.rows.map((r: { offer: string }) => r.offer), ["Borealis iOS"]);
  assert.equal(analyst.totals.revenue, 4000);

  const client = (await call("client", `/stats/report?${RANGE}&groupBy=offer`)).body;
  assert.deepEqual(client.rows.map((r: { offer: string }) => r.offer), ["Acme iOS"]);
  assert.equal(client.totals.spend, 400);

  for (const who of ["analyst", "client"]) {
    for (const path of [`/stats/report?${RANGE}&groupBy=date`, `/stats/rows?${RANGE}`, `/stats/summary?${RANGE}`]) {
      const text = JSON.stringify((await call(who, path)).body);
      assert.doesNotMatch(text, /cost|profit|margin|fetched|edit/, `${who} ${path}`);
      if (who === "client") assert.doesNotMatch(text, /revenue/);
    }
  }
  assert.equal((await call("client", `/stats/report?${RANGE}&campaignId=${ids.a2}`)).status, 403);
});

test("value filters keep matching rows, total only those, and refuse hidden metrics", async () => {
  const r = (await call("admin", `/stats/report?${RANGE}&groupBy=offer&where=installs:gt:100`)).body;
  assert.deepEqual(r.rows.map((x: { offer: string }) => x.offer), ["Acme iOS", "Borealis iOS"]);
  assert.equal(r.totals.installs, 2200);
  assert.equal((await call("admin", `/stats/report?${RANGE}&groupBy=offer&where=installs:gt:100,cvr:gte:0.1,revenue:lt:500`)).body.rows.length, 1);
  assert.equal((await call("admin", `/stats/rows?${RANGE}&where=installs:lte:10`)).body.total, 2);
  assert.equal((await call("admin", `/stats/report?${RANGE}&where=installs:gt:999999`)).body.totals.installs, 0);
  for (const path of ["report", "rows"]) {
    assert.equal((await call("client", `/stats/${path}?${RANGE}&where=profit:gt:1`)).status, 403);
    assert.equal((await call("admin", `/stats/${path}?${RANGE}&where=installs:gt:1;DROP`)).status, 403);
  }
});

test("tools and admin screens are closed to roles without them", async () => {
  const cases: [string, string, string, number][] = [
    ["client", "/users", "GET", 403], ["analyst", "/roles", "GET", 403], ["manager", "/users", "GET", 403], ["manager", "/roles", "POST", 403],
    ["client", "/admin/clients", "GET", 403], ["analyst", "/uploads", "GET", 403], ["analyst", "/appsflyer/status", "GET", 403],
    ["manager", "/uploads", "GET", 200], ["manager", "/appsflyer/status", "GET", 200], ["admin", "/users", "GET", 200],
  ];
  for (const [who, path, method, status] of cases) assert.equal((await call(who, path, method, method === "GET" ? undefined : {})).status, status, `${who} ${path}`);
  assert.equal((await call("analyst", `/overrides/${ids.row}/installs`, "PUT", { value: 1 })).status, 403);
  assert.equal((await call("manager", `/overrides/${ids.row}/installs`, "PUT", { value: 100 })).status, 200);
  assert.equal((await call("manager", `/admin/campaigns/${ids.a1}`, "PATCH", { revenueRate: 9 })).status, 403);
  assert.doesNotMatch(JSON.stringify((await call("manager", "/admin/campaigns")).body), /Rate/);
  assert.match(JSON.stringify((await call("admin", "/admin/campaigns")).body), /revenueRate/);
});

test("a custom role limits screens and metrics straight away", async () => {
  const input = { name: "Installs only", side: "CLIENT", allOffers: true, permissions: ["overview", "funnel"], metrics: ["clicks"] };
  const made = await call("admin", "/roles", "POST", input);
  assert.equal(made.status, 201);
  assert.equal(made.body.allOffers, false); // never for clients
  assert.equal((await call("admin", "/roles", "POST", { ...input, name: "installs ONLY" })).status, 409);
  assert.equal((await call("admin", "/roles", "POST", { ...input, name: "x", metrics: ["profit"] })).status, 400);

  assert.equal((await call("admin", `/users/${ids.client}`, "PATCH", { roleId: made.body.id })).status, 200);
  assert.equal((await call("client", `/stats/rows?${RANGE}`)).status, 403);
  assert.equal((await call("client", `/stats/sites?${RANGE}`)).status, 403);
  assert.equal((await call("client", "/reports")).status, 403);
  assert.deepEqual((await call("client", `/stats/report?${RANGE}`)).body.totals, { clicks: 2000 });
  assert.deepEqual((await call("client", `/stats/events?${RANGE}`)).body.map((e: { eventName: string }) => e.eventName), ["open"]);

  assert.equal((await call("admin", `/roles/${made.body.id}`, "DELETE")).status, 409);
  assert.equal((await call("admin", `/users/${ids.client}`, "PATCH", { roleId: "role_client" })).status, 200);
  assert.equal((await call("admin", `/roles/${made.body.id}`, "DELETE")).status, 200);
});

test("users: role, client and offers must fit, and the last admin stays", async () => {
  const u = { email: "New@Test.local", name: "New", password: "long-enough", roleId: "role_client" };
  assert.equal((await call("admin", "/users", "POST", u)).status, 400); // no client
  assert.equal((await call("admin", "/users", "POST", { ...u, clientId: ids.acme, campaignIds: [ids.b1] })).status, 400); // other client's offer
  const made = await call("admin", "/users", "POST", { ...u, clientId: ids.acme, campaignIds: [ids.a1] });
  assert.equal(made.status, 201);
  assert.equal((await call("admin", "/users", "POST", { ...u, clientId: ids.acme })).status, 409);
  assert.doesNotMatch(JSON.stringify(made.body), /password/i);

  assert.equal((await call("admin", `/users/${ids.admin}`, "PATCH", { active: false })).status, 400);
  assert.equal((await call("admin", `/users/${ids.admin}`, "PATCH", { roleId: "role_manager" })).status, 400);
  assert.equal((await call("admin", "/users")).status, 200); // rolled back
  // With two admins, both leaving at once must still keep one.
  assert.equal((await call("admin", `/users/${ids.manager}`, "PATCH", { roleId: "role_admin" })).status, 200);
  const both = await Promise.all([call("admin", `/users/${ids.admin}`, "PATCH", { active: false }), call("admin", `/users/${ids.manager}`, "PATCH", { active: false })]);
  assert.equal(await prisma.user.count({ where: { active: true, roleId: "role_admin" } }), 1, JSON.stringify(both.map((b) => b.status)));
  await prisma.user.updateMany({ where: { id: { in: [ids.admin, ids.manager] } }, data: { active: true } });
  await prisma.user.update({ where: { id: ids.manager }, data: { roleId: "role_manager" } });

  assert.equal((await call("admin", "/roles/role_admin", "PUT", { name: "A", allOffers: false, permissions: ["overview"], metrics: ["clicks"] })).status, 400);
  assert.equal((await call("admin", "/roles/role_admin", "DELETE")).status, 400);
});

test("shared reports reach the chosen role without its hidden metrics", async () => {
  const config = { groupBy: ["offer"], metrics: ["profit", "installs"], range: "last30", where: "profit:gt:5,installs:gt:1" };
  const saved = await call("admin", "/reports", "PUT", { name: "Weekly", config });
  assert.equal((await call("client", "/reports")).body.length, 0);
  assert.equal((await call("manager", `/reports/${saved.body.id}/share`, "PUT", { roleIds: ["role_client"] })).status, 403);
  assert.equal((await call("admin", `/reports/${saved.body.id}/share`, "PUT", { roleIds: ["role_client"] })).status, 200);
  const [r] = (await call("client", "/reports")).body;
  assert.deepEqual([r.own, r.limited, r.config.metrics, r.config.where], [false, true, ["installs"], "installs:gt:1"]);
  assert.equal((await call("analyst", "/reports")).body.length, 0);
  assert.equal((await call("client", `/reports/${saved.body.id}`, "DELETE")).status, 404);
});

test("column choices are saved per user and screen", async () => {
  assert.equal((await call("client", "/auth/me/views/daily", "PUT", { columns: ["installs", "date"] })).status, 200);
  assert.deepEqual((await call("client", "/auth/me")).body.views, { daily: ["installs", "date"] });
  assert.deepEqual((await call("admin", "/auth/me")).body.views, {});
  await call("client", "/auth/me/views/daily", "PUT", { columns: [] });
  assert.deepEqual((await call("client", "/auth/me")).body.views, {});
  assert.equal((await call("client", "/auth/me/views/nope", "PUT", { columns: [] })).status, 400);
});

test("login: hosting cookie, password check and attempt limit", async () => {
  const { port } = server.address() as AddressInfo;
  const { default: bcrypt } = await import("bcryptjs");
  const right = "correct-horse";
  await prisma.user.update({ where: { id: ids.manager }, data: { passwordHash: await bcrypt.hash(right, 4) } });
  const login = (email: string, password: string) => fetch(`http://127.0.0.1:${port}/api/auth/login`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }),
  });
  const ok = await login("manager@test.local", right);
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get("set-cookie") ?? "", /^__session=.*HttpOnly/);
  assert.equal(ok.headers.get("cache-control"), "private, no-store");
  for (let i = 0; i < 10; i++) assert.equal((await login("manager@test.local", "wrong")).status, 401);
  assert.equal((await login("Manager@test.local", right)).status, 429); // even the right password waits
  assert.equal((await login("client@test.local", "wrong")).status, 401); // other accounts aren't affected
});

test("compressed request bodies are accepted", async () => {
  const { port } = server.address() as AddressInfo;
  const { gzipSync } = await import("node:zlib");
  const res = await fetch(`http://127.0.0.1:${port}/api/auth/me/views/daily`, {
    method: "PUT", headers: { "Content-Type": "application/json", "Content-Encoding": "gzip", Cookie: `__session=${signSession(ids.admin)}` },
    body: gzipSync(JSON.stringify({ columns: ["installs"] })),
  });
  assert.equal(res.status, 200);
});
