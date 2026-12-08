/** Turns raw report rows + a column mapping into validated DailyStat values. */

export const STANDARD_FIELDS = [
  "date", "campaign", "source", "clicks", "installs", "actions", "spend", "revenue",
] as const;
export type StandardField = (typeof STANDARD_FIELDS)[number];
export type Mapping = Partial<Record<StandardField, string>>;

export interface MappedRow {
  date: string; // YYYY-MM-DD
  campaign: string;
  source: string | null;
  clicks: number; installs: number; actions: number; spend: number; revenue: number;
}

const pad = (n: number) => String(n).padStart(2, "0");

function validYmd(y: number, m: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/**
 * Accepts YYYY-MM-DD (optionally with a time), DD/MM/YYYY or DD-MM-YYYY (day first,
 * the Indian convention), and Excel serial day numbers.
 */
export function parseDate(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (typeof v === "number") {
    if (v < 20000 || v > 80000) return null; // outside ~1954–2119: not an Excel date
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5);
    return dt.toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/);
  if (m) return validYmd(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return validYmd(+m[3], +m[2], +m[1]);
  return null;
}

/** "₹1,234.50", "Rs. 500", "INR 12", "1 234", "" -> number. Returns NaN when it isn't one number. */
export function parseNumber(v: unknown): number {
  if (v == null || v === "") return 0;
  if (typeof v === "number") return v;
  const s = String(v).replace(/[,\s]/g, "");
  if (s === "" || s === "-") return 0;
  // Allow a non-numeric prefix/suffix (currency, %), but exactly one number.
  const m = s.match(/^[^\d-]*(-?\d+(?:\.\d+)?)[^\d]*$/);
  return m ? Number(m[1]) : NaN;
}

export interface RowError { row: number; message: string }

export function mapRows(rows: Record<string, unknown>[], mapping: Mapping) {
  const ok: MappedRow[] = [];
  const errors: RowError[] = [];
  const cell = (r: Record<string, unknown>, f: StandardField) => (mapping[f] ? r[mapping[f]!] : undefined);

  rows.forEach((r, i) => {
    const rowNo = i + 2; // header is row 1 in the user's file
    const date = parseDate(cell(r, "date"));
    const campaign = String(cell(r, "campaign") ?? "").trim();
    if (!date) return errors.push({ row: rowNo, message: `Unreadable date "${cell(r, "date") ?? ""}"` });
    if (!campaign) return errors.push({ row: rowNo, message: "Missing campaign" });

    const nums = {} as Record<"clicks" | "installs" | "actions" | "spend" | "revenue", number>;
    for (const f of ["clicks", "installs", "actions", "spend", "revenue"] as const) {
      const n = parseNumber(cell(r, f));
      if (!Number.isFinite(n) || n < 0) return errors.push({ row: rowNo, message: `Bad ${f} value "${cell(r, f)}"` });
      nums[f] = n;
    }
    const source = String(cell(r, "source") ?? "").trim() || null;
    ok.push({ date, campaign, source, ...nums });
  });

  return { ok, errors };
}

/** Rows for the same day/campaign/source (e.g. split by country) are summed. */
export function aggregate(rows: MappedRow[]): MappedRow[] {
  const byKey = new Map<string, MappedRow>();
  for (const r of rows) {
    const key = `${r.date}\u0000${r.campaign}\u0000${r.source ?? ""}`;
    const cur = byKey.get(key);
    if (!cur) { byKey.set(key, { ...r }); continue; }
    cur.clicks += r.clicks; cur.installs += r.installs; cur.actions += r.actions;
    cur.spend += r.spend; cur.revenue += r.revenue;
  }
  return [...byKey.values()];
}
