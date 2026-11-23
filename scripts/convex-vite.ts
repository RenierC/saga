import { spawnSync } from "node:child_process";

const text = await Bun.file(".env.local").text().catch(() => "");
for (const key of ["CONVEX_DEPLOY_KEY", "CONVEX_SELF_HOSTED_URL", "CONVEX_SELF_HOSTED_ADMIN_KEY"]) {
  if (process.env[key]) throw new Error(`Refusing experimental Vite startup with inherited ${key}.`);
}
const url = text.match(/^VITE_CONVEX_URL=(.*)$/m)?.[1]?.trim();
if (!url || !/^http:\/\/127\.0\.0\.1:\d+$/.test(url)) {
  throw new Error("Local Convex URL missing or non-loopback; run the Saga local initializer, then `bun run convex:dev`.");
}
const ownership = spawnSync("bun", ["scripts/convex-local.ts", "verify", url], { stdio: "inherit" });
if (ownership.status !== 0) throw new Error("Refusing Vite startup: owned local Convex backend is not verified.");
if (process.env.VITE_CONVEX_URL && process.env.VITE_CONVEX_URL !== url) {
  throw new Error("Refusing Vite startup: inherited VITE_CONVEX_URL conflicts with this worktree.");
}
const port = process.env.SAGA_WEB_PORT ?? "34391";
if (!/^\d+$/.test(port)) throw new Error("SAGA_WEB_PORT must be a numeric port.");
const child = Bun.spawn([
  "bunx", "--bun", "vite", "--host", "127.0.0.1", "--port", port,
  "--strictPort", "--config", "../../vite.config.ts",
], {
  cwd: "src/web",
  env: { ...process.env, VITE_CONVEX_URL: url, VITE_SAGA_BOOKS_CONVEX: "true" },
  stdout: "inherit",
  stderr: "inherit",
  stdin: "inherit",
});
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => child.kill(signal));
const ownershipMonitor = setInterval(() => {
  const current = spawnSync("bun", ["scripts/convex-local.ts", "verify", url, "--quiet"], { stdio: "ignore" });
  if (current.status !== 0) {
    clearInterval(ownershipMonitor);
    child.kill("SIGTERM");
  }
}, 750);
const exitCode = await child.exited;
clearInterval(ownershipMonitor);
process.exit(exitCode);
