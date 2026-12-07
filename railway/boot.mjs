// SignuDoc on Railway: one process tree that does what Vercel does around the
// app. Railway discards an image's ENTRYPOINT and execs the start command raw,
// so all of this lives in the image's CMD and the template sets no start
// command.
//
//   1. Make the storage directory inside the volume. Railway volumes ship a
//      lost+found at the mount root, so files live in a subdirectory.
//   2. Apply database migrations (Vercel runs them in its build). Postgres can
//      still be starting on a fresh deploy, so retry for up to three minutes.
//   3. Start Next.js on ::, which answers on IPv6 (Railway's private network)
//      and IPv4 (Railway's healthchecker).
//   4. Call the routes Vercel's cron would call (vercel.json): the daily
//      cleanup, which also sends automatic reminders and deadline notices, and
//      the webhook retries. With STRICT_SECRETS=1 they need CRON_SECRET.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const port = process.env.PORT || "3000";
const storageDir = process.env.STORAGE_LOCAL_DIR || "/data/storage";
const firstRunSeconds = Number(process.env.SIGNUDOC_SCHEDULER_FIRST_RUN_SECONDS || 600);
const everySeconds = Number(process.env.SIGNUDOC_SCHEDULER_EVERY_SECONDS || 86400);

mkdirSync(storageDir, { recursive: true });

for (let attempt = 1; ; attempt++) {
  const r = spawnSync("node", ["db/migrate.mjs"], { stdio: "inherit" });
  if (r.status === 0) break;
  if (attempt >= 18) {
    console.error("[boot] migrations failed 18 times, giving up");
    process.exit(1);
  }
  console.error(`[boot] migrations failed (attempt ${attempt}), retrying in 10s`);
  await new Promise((res) => setTimeout(res, 10_000));
}

const app = spawn("node_modules/.bin/next", ["start", "-H", "::", "-p", port], { stdio: "inherit" });
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => app.kill(sig));
app.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));

async function runJobs() {
  const headers = process.env.CRON_SECRET ? { authorization: `Bearer ${process.env.CRON_SECRET}` } : {};
  for (const path of ["/api/internal/retention", "/api/internal/webhooks"]) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}${path}`, { method: "POST", headers });
      console.log(`[boot] scheduler: ${path} ${r.status}`);
    } catch (error) {
      console.error(`[boot] scheduler: ${path} failed: ${error.message}`);
    }
  }
}

setTimeout(() => {
  runJobs();
  setInterval(runJobs, everySeconds * 1000).unref();
}, firstRunSeconds * 1000).unref();
