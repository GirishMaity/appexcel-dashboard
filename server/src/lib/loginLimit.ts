/**
 * Limits password guessing: 10 failed logins per email in 15 minutes.
 * Kept in memory, so it assumes one server instance (Cloud Run max-instances=1).
 */
const MAX = 10;
const WINDOW = 15 * 60_000;
const failures = new Map<string, { count: number; until: number }>();

export function isBlocked(email: string) {
  const f = failures.get(email);
  return !!f && f.until > Date.now() && f.count >= MAX;
}

export function recordFailure(email: string) {
  const now = Date.now();
  if (failures.size > 10_000) for (const [k, v] of failures) if (v.until <= now) failures.delete(k);
  const f = failures.get(email);
  if (f && f.until > now) f.count++;
  else failures.set(email, { count: 1, until: now + WINDOW });
}

export const clearFailures = (email: string) => void failures.delete(email);
