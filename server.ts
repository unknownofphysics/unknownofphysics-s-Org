import "dotenv/config";
import express from "express";
import path from "path";
import { createApiApp } from "./src/server/app.ts";
import { syncPublishedExamResultSmsSweep } from "./src/server/exams/routes.ts";
import { flushExamsToDiskSync } from "./src/server/exams/store.ts";
import { flushPaymentsToDiskSync } from "./src/server/payments/store.ts";
import {
  flushCloudSyncNow,
  hydrateAllFromCloud,
} from "./src/server/storage/dataDir.ts";

async function startServer() {
  await hydrateAllFromCloud();
  const app = createApiApp();
  const PORT = Number(process.env.PORT) || 3000;

  // Vite integration
  let vite: { middlewares: express.RequestHandler; close: () => Promise<void> } | null = null;
  if (process.env.NODE_ENV !== "production") {
    process.env.DISABLE_HMR = process.env.DISABLE_HMR || "true";
    const { createServer: createViteServer } = await import("vite");
    vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath, { maxAge: "1h" }));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  let retries = 0;
  const resultSmsInterval = setInterval(() => {
    void syncPublishedExamResultSmsSweep().catch(() => undefined);
  }, 30000);
  resultSmsInterval.unref?.();

  const listenWithRetry = () => {
    const server = app.listen(PORT, "0.0.0.0", () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });

    // Keep connections alive cleanly for high-concurrency exam bursts
    server.keepAliveTimeout = 65000;
    server.headersTimeout = 66000;

    server.on("error", (err: NodeJS.ErrnoException) => {
      if (err.code === "EADDRINUSE" && retries < 3) {
        retries += 1;
        console.warn(`Port ${PORT} busy, retrying (${retries}/3)...`);
        setTimeout(listenWithRetry, 500);
        return;
      }
      console.error("Server error:", err);
      process.exit(1);
    });

    const shutdown = async () => {
      clearInterval(resultSmsInterval);
      flushExamsToDiskSync();
      flushPaymentsToDiskSync();
      try {
        await flushCloudSyncNow();
      } catch {
        // ignore
      }
      try {
        if (vite) await vite.close();
      } catch {
        // ignore
      }
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 1000).unref();
    };

    process.once("SIGTERM", shutdown);
    process.once("SIGINT", shutdown);
  };

  listenWithRetry();
}

startServer();
