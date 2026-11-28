import express from "express";
import helmet from "helmet";
import cors from "cors";
import { config } from "./lib/config.js";
import { errorHandler, notFound } from "./lib/http.js";
import { authRouter } from "./routes/auth.js";
import { contentRouter } from "./routes/content.js";
import { communityRouter } from "./routes/community.js";
import { studebateRouter } from "./routes/studebate.js";
import { meRouter } from "./routes/me.js";
import { adminRouter } from "./routes/admin.js";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(helmet({ crossOriginResourcePolicy: { policy: "same-site" } }));
  app.use(cors({
    origin(origin, cb) {
      // Native clients (no Origin) and configured web origins only.
      if (!origin || config.corsOrigins.includes(origin)) return cb(null, true);
      cb(null, false);
    },
    credentials: false,
  }));
  app.use(express.json({ limit: "200kb" }));

  app.get("/api/health", (_req, res) => { res.json({ ok: true }); });
  app.use("/api/auth", authRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api", contentRouter, communityRouter, studebateRouter, meRouter);
  app.use((_req, _res, next) => next(notFound("No such endpoint")));
  app.use(errorHandler);
  return app;
}
