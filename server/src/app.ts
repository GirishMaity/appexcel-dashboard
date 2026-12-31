import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { authRouter } from "./routes/auth.js";
import { usersRouter } from "./routes/users.js";
import { statsRouter } from "./routes/stats.js";
import { adminRouter } from "./routes/admin.js";
import { uploadsRouter } from "./routes/uploads.js";
import { appsflyerRouter } from "./routes/appsflyer.js";
import { reportsRouter } from "./routes/reports.js";
import { rolesRouter } from "./routes/roles.js";
import { overridesRouter } from "./routes/overrides.js";

if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is not set");

export const app = express();
app.disable("x-powered-by");
app.use((_req, res, next) => {
  // Per-user data: never cached by the browser or the hosting CDN.
  res.set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer" });
  next();
});
app.use(cors({ origin: process.env.CLIENT_ORIGIN, credentials: true }));
app.use(express.json({ limit: "50mb" })); // uploads send parsed rows as JSON
app.use(cookieParser());

app.get("/api/health", (_req, res) => res.json({ ok: true }));
app.use("/api/auth", authRouter);
app.use("/api/users", usersRouter);
app.use("/api/roles", rolesRouter);
app.use("/api/stats", statsRouter);
app.use("/api/admin", adminRouter);
app.use("/api/uploads", uploadsRouter);
app.use("/api/appsflyer", appsflyerRouter);
app.use("/api/reports", reportsRouter);
app.use("/api/overrides", overridesRouter);
