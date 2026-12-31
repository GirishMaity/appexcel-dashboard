import "dotenv/config";
import { prisma } from "./db.js";
import { runDailySync } from "./lib/appsflyerSync.js";

/** One daily AppsFlyer sync, then exit. Run by a scheduled Cloud Run job. */
try {
  if (await runDailySync()) process.exitCode = 1;
} catch (e) {
  console.error("AppsFlyer sync error:", (e as Error).message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
