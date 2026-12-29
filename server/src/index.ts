import "dotenv/config";
import { app } from "./app.js";
import { startScheduler } from "./lib/appsflyerSync.js";

const port = Number(process.env.PORT ?? 4000);
app.listen(port, () => {
  console.log(`API listening on http://localhost:${port}`);
  startScheduler();
});
