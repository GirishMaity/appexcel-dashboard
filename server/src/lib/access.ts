import type { AccessRole, RoleSide } from "@prisma/client";

/** Everything a role can be given. The client mirrors these keys in access.ts and metrics.ts. */
export const PAGES = ["overview", "reports", "publishers", "funnel", "daily"] as const;
export const TOOLS = ["corrections", "offers", "appsflyer", "upload"] as const;
export type Permission = (typeof PAGES)[number] | (typeof TOOLS)[number];

export const METRICS: Record<RoleSide, string[]> = {
  INTERNAL: ["revenue", "cost", "profit", "margin", "conversions", "installs", "clicks", "cvr", "cr", "ecpi", "ecpa"],
  // Advertisers see Appexcel's revenue as their spend. Cost, profit and margin do not exist for them.
  CLIENT: ["spend", "conversions", "installs", "clicks", "cvr", "cr", "cpi", "cpa"],
};

export interface Access {
  id: string;
  name: string;
  side: RoleSide;
  isAdmin: boolean;
  allOffers: boolean;
  permissions: string[];
  metrics: string[];
}

/** The role as enforced: admins get everything, and a role never gets metrics from the other side. */
export function accessOf(r: AccessRole): Access {
  return {
    id: r.id, name: r.name, side: r.side, isAdmin: r.isAdmin,
    allOffers: r.isAdmin || (r.side === "INTERNAL" && r.allOffers),
    permissions: r.isAdmin ? [...PAGES, ...TOOLS] : r.permissions,
    metrics: METRICS[r.side].filter((m) => r.isAdmin || r.metrics.includes(m)),
  };
}

/** Any two of each trio give the third. */
const TRIOS = [
  ["revenue", "cost", "profit"], ["revenue", "profit", "margin"], ["revenue", "cost", "margin"], ["cost", "profit", "margin"],
  ["ecpi", "revenue", "installs"], ["ecpa", "revenue", "conversions"], ["ecpi", "ecpa", "cvr"],
  ["cpi", "spend", "installs"], ["cpa", "spend", "conversions"], ["cpi", "cpa", "cvr"],
  ["cvr", "conversions", "installs"], ["cr", "conversions", "clicks"],
];
const MONEY = ["revenue", "cost", "profit", "margin", "spend"];

/** Money metrics that are not in the list but could be worked out from it. */
export function leakedMoney(metrics: string[]): string[] {
  const known = new Set(metrics);
  for (let grew = true; grew; ) {
    grew = false;
    for (const t of TRIOS) {
      const missing = t.filter((m) => !known.has(m));
      if (missing.length === 1) { known.add(missing[0]); grew = true; }
    }
  }
  return MONEY.filter((m) => known.has(m) && !metrics.includes(m));
}

export interface RoleInput { side: RoleSide; allOffers: boolean; permissions: string[]; metrics: string[] }

/** Why this role can't be saved, or null. */
export function roleProblem(r: RoleInput): string | null {
  const badMetric = r.metrics.find((m) => !METRICS[r.side].includes(m));
  if (badMetric) return r.side === "CLIENT" ? `Client roles can't be given ${badMetric}` : `Unknown metric ${badMetric}`;
  if (!r.permissions.some((p) => (PAGES as readonly string[]).includes(p))) return "Choose at least one screen";
  if (!r.metrics.length) return "Choose at least one metric";
  const leaked = leakedMoney(r.metrics);
  if (leaked.length) return `Hidden ${leaked.join(", ")} could still be worked out from the ticked metrics. Tick ${leaked.length > 1 ? "them" : "it"} or untick a related metric`;

  const tools = r.permissions.filter((p) => (TOOLS as readonly string[]).includes(p));
  if (tools.length) {
    if (r.side === "CLIENT") return "Client roles are view only";
    if (!r.allOffers) return "Tools that change data need access to all offers";
  }
  if (tools.includes("corrections")) {
    if (!r.permissions.includes("daily")) return "Corrections are made on the Daily data screen: tick it too";
    if (["clicks", "installs", "conversions", "revenue", "cost"].some((m) => !r.metrics.includes(m))) return "Corrections need clicks, installs, conversions, revenue and cost";
  }
  if (tools.includes("offers") && ["revenue", "cost"].some((m) => !r.metrics.includes(m))) return "The Offers screen shows rates, so it needs revenue and cost";
  return null;
}
