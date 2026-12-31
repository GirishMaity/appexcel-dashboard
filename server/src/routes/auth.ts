import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../db.js";
import { COOKIE, requireAuth, signSession } from "../middleware/auth.js";
import { accessOf } from "../lib/access.js";
import { clearFailures, isBlocked, recordFailure } from "../lib/loginLimit.js";

export const authRouter = Router();

/** The signed-in user, what their role allows, and their column choices. */
async function profile(id: string) {
  const u = await prisma.user.findUniqueOrThrow({ where: { id }, include: { role: true, views: true } });
  return {
    id: u.id, name: u.name, email: u.email, access: accessOf(u.role),
    views: Object.fromEntries(u.views.map((v) => [v.screen, v.columns])),
  };
}

const cookieOptions = { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" } as const;
const loginBody = z.object({ email: z.string().email(), password: z.string().min(1) });

authRouter.post("/login", async (req, res) => {
  const parsed = loginBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Email and password required" });
  const email = parsed.data.email.toLowerCase();
  if (isBlocked(email)) return res.status(429).json({ error: "Too many attempts. Try again in 15 minutes" });
  // Counted before the password check, so parallel guesses can't slip past the limit.
  recordFailure(email);
  const user = await prisma.user.findUnique({ where: { email } });
  const ok = user && user.active && (await bcrypt.compare(parsed.data.password, user.passwordHash));
  if (!ok) return res.status(401).json({ error: "Invalid email or password" });

  clearFailures(email);
  res.cookie(COOKIE, signSession(user.id), {
    ...cookieOptions,
    maxAge: 12 * 60 * 60 * 1000,
  });
  res.json(await profile(user.id));
});

authRouter.post("/logout", (_req, res) => {
  res.clearCookie(COOKIE, cookieOptions);
  res.json({ ok: true });
});

authRouter.get("/me", requireAuth, async (req, res) => {
  res.json(await profile(req.user!.id));
});

/** Save which columns this user sees on a screen, in order. An empty list goes back to the default. */
const viewParams = z.enum(["overview", "overview.cards", "publishers", "reports", "daily"]);
authRouter.put("/me/views/:screen", requireAuth, async (req, res) => {
  const screen = viewParams.safeParse(req.params.screen);
  const body = z.object({ columns: z.array(z.string().max(30)).max(30) }).safeParse(req.body);
  if (!screen.success || !body.success) return res.status(400).json({ error: "Unknown screen or columns" });
  const key = { userId: req.user!.id, screen: screen.data };
  const { columns } = body.data;
  if (!columns.length) await prisma.userView.deleteMany({ where: key });
  else await prisma.userView.upsert({ where: { userId_screen: key }, update: { columns }, create: { ...key, columns } });
  res.json({ ok: true });
});
