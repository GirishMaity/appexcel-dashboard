import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import type { Role } from "@prisma/client";
import { prisma } from "../db.js";

export interface AuthUser {
  id: string;
  role: Role;
  clientId: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export const COOKIE = "session";

export function signSession(user: AuthUser): string {
  return jwt.sign(user, process.env.JWT_SECRET!, { expiresIn: "12h" });
}

/** Verifies the session cookie and re-checks that the user is still active. */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = req.cookies?.[COOKIE];
  if (!token) return res.status(401).json({ error: "Not signed in" });
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET!) as AuthUser;
    const user = await prisma.user.findUnique({ where: { id: payload.id } });
    if (!user || !user.active) return res.status(401).json({ error: "Account inactive" });
    req.user = { id: user.id, role: user.role, clientId: user.clientId };
    next();
  } catch {
    res.status(401).json({ error: "Session expired" });
  }
}

export function requireSupervisor(req: Request, res: Response, next: NextFunction) {
  if (req.user?.role !== "SUPERVISOR") return res.status(403).json({ error: "Supervisor only" });
  next();
}

/**
 * The campaign ids this user may read, or null for "all" (supervisor).
 * Every data query must pass through this.
 */
export async function visibleCampaignIds(user: AuthUser): Promise<string[] | null> {
  if (user.role === "SUPERVISOR") return null;
  const rows = await prisma.campaignAssignment.findMany({
    where: { userId: user.id, campaign: { clientId: user.clientId ?? "" } },
    select: { campaignId: true },
  });
  return rows.map((r) => r.campaignId);
}
