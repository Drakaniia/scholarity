import { createApp } from "./app.js";
import { config } from "./lib/config.js";
import { migrate } from "./lib/db.js";
import { sendEventReminders } from "./lib/notify.js";
import { seedIfEmpty } from "./seed.js";

await migrate();
await seedIfEmpty();
createApp().listen(config.port, () => {
  console.log(`Scholarity API on http://localhost:${config.port}  (db: ${config.databaseUrl ? "postgres" : "embedded PGlite"})`);
});
setInterval(() => sendEventReminders().catch((e) => console.error("reminders", e)), 15 * 60_000).unref();
sendEventReminders().catch(() => {});
