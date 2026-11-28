import { migrate, closeDb } from "./lib/db.js";
await migrate();
await closeDb();
console.log("Migrations applied");
