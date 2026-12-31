import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { prisma } from "../db.js";
import { accessOf, type Access, type Permission } from "../lib/access.js";

export interface AuthUser {
  id: string;
  clientId: string | null;
  access: Access;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

/** Firebase Hosting only forwards a cookie with this exact name to the server. */
export const COOKIE = "__session";

/** Only the id is in the token: role and access are read on every request, so changes apply at once. */
export function signSession(userId: string): string {
  return jwt.sign({ id: userId }, process.env.JWT_SECRET!, { expiresIn: "12h" });
}

/** Verifies the session cookie and re-checks that the user is still active. */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = req.cookies?.[COOKIE];
  if (!token) return res.status(401).json({ error: "Not signed in" });
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET!) as { id: string };
    const user = await prisma.user.findUnique({ where: { id: payload.id }, include: { role: true } });
    if (!user || !user.active) return res.status(401).json({ error: "Account inactive" });
    req.user = { id: user.id, clientId: user.clientId, access: accessOf(user.role) };
    next();
  } catch {
    res.status(401).json({ error: "Session expired" });
  }
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.user?.access.isAdmin) return res.status(403).json({ error: "Admins only" });
  next();
}

/** Passes when the user's role has any of these screens or tools. */
export const requireAny = (...perms: Permission[]) => (req: Request, res: Response, next: NextFunction) => {
  if (!perms.some((p) => req.user?.access.permissions.includes(p))) return res.status(403).json({ error: "Your role doesn't include this" });
  next();
};

/**
 * The campaign ids this user may read, or null for "all".
 * Every data query must pass through this.
 */
export async function visibleCampaignIds(user: AuthUser): Promise<string[] | null> {
  if (user.access.allOffers) return null;
  const rows = await prisma.campaignAssignment.findMany({
    where: { userId: user.id, ...(user.access.side === "CLIENT" ? { campaign: { clientId: user.clientId ?? "" } } : {}) },
    select: { campaignId: true },
  });
  return rows.map((r) => r.campaignId);
}
