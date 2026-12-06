import crypto from "node:crypto";
import express from "express";
import compression from "compression";
import { createPaymentsRouter } from "./payments/routes.ts";
import { createCoursesRouter } from "./courses/routes.ts";
import { createExamsRouter, syncPublishedExamResultSmsSweep } from "./exams/routes.ts";
import { createMentorsRouter } from "./mentors/routes.ts";
import { createAdminAuthRouter } from "./admin/authRoutes.ts";
import { createStudentAuthRouter } from "./students/authRoutes.ts";
import { createNotificationsRouter } from "./notifications/routes.ts";
import { createRoutinesRouter } from "./routines/routes.ts";
import { createShopRouter } from "./shop/routes.ts";
import { expireDueEnrollmentsBatch } from "./access/accessGuard.ts";
import {
  flushCloudSyncNow,
  getCloudSyncStatus,
  hasPendingCloudSync,
  hydrateAllFromCloud,
  isServerlessRuntime,
} from "./storage/dataDir.ts";

function isAuthorizedCronRequest(req: express.Request): boolean {
  const configuredSecret = process.env.CRON_SECRET?.trim();
  if (!configuredSecret) {
    return false;
  }

  const authHeader = String(req.headers.authorization || "");
  const bearerToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const headerToken = String(req.headers["x-cron-secret"] || "").trim();
  const provided = bearerToken || headerToken;

  if (!provided) return false;
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(configuredSecret, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function createApiApp(): express.Express {
  const app = express();

  app.set("trust proxy", 1);

  // Ensure Vercel cloud data hydration has completed before serving API routes
  app.use("/api", async (_req, _res, next) => {
    try {
      await hydrateAllFromCloud();
    } catch {
      // non-fatal; routes fall back to local dataDir
    }
    next();
  });

  // On Vercel serverless, flush pending mutations to Vercel KV/Blob BEFORE finalizing HTTP responses
  if (isServerlessRuntime()) {
    app.use("/api", (req, res, next) => {
      const method = req.method.toUpperCase();
      if (!["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
        return next();
      }
      const origJson = res.json.bind(res);
      const origSend = res.send.bind(res);
      let flushed = false;

      res.json = ((body?: any) => {
        if (!flushed && hasPendingCloudSync()) {
          flushed = true;
          void flushCloudSyncNow()
            .catch(() => undefined)
            .finally(() => origJson(body));
          return res;
        }
        flushed = true;
        return origJson(body);
      }) as any;

      res.send = ((body?: any) => {
        if (!flushed && hasPendingCloudSync()) {
          flushed = true;
          void flushCloudSyncNow()
            .catch(() => undefined)
            .finally(() => origSend(body));
          return res;
        }
        flushed = true;
        return origSend(body);
      }) as any;

      next();
    });
  }

  // Gzip/deflate compression for fast exam/course JSON delivery (skip video range streams)
  app.use(
    compression({
      threshold: 1024,
      filter: (req, res) => {
        if (req.path.includes("/stream")) return false;
        return compression.filter(req, res);
      },
    })
  );

  // JSON parsing middleware
  app.use(express.json({ limit: "25mb" }));

  // API Routes
  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      message: "Unknown Of Physics API is running",
      cloudStorage: getCloudSyncStatus(),
    });
  });

  app.all("/api/cron/expire-enrollments", async (req, res) => {
    if (!isAuthorizedCronRequest(req)) {
      return res.status(401).json({ error: "Unauthorized cron request" });
    }
    try {
      const result = await expireDueEnrollmentsBatch();
      const resultSmsSent = await syncPublishedExamResultSmsSweep().catch(() => 0);
      if (hasPendingCloudSync()) {
        await flushCloudSyncNow();
      }
      return res
        .setHeader("Cache-Control", "no-store, private")
        .json({ ok: true, resultSmsSent, ...result });
    } catch (err) {
      console.error("[Cron Expire Error]", err);
      return res.status(500).json({ error: "Failed to run expiration batch" });
    }
  });

  app.use("/api/admin/auth", createAdminAuthRouter());
  app.use("/api/student/auth", createStudentAuthRouter());
  app.use("/api/notifications", createNotificationsRouter());
  app.use("/api/routines", createRoutinesRouter());
  app.use("/api/payments", createPaymentsRouter());
  app.use("/api/mentors", createMentorsRouter());
  app.use("/api/shop", createShopRouter());
  app.use("/api/courses", createExamsRouter());
  app.use("/api/courses", createCoursesRouter());

  return app;
}
