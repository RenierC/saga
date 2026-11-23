import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { resolvePatchedConvexCli } from "./convex-runtime";

const envText = await Bun.file(".env.local").text();
const deployment = envText.match(/^CONVEX_DEPLOYMENT=(.*)$/m)?.[1]?.trim();
const endpoint = envText.match(/^VITE_CONVEX_URL=(.*)$/m)?.[1]?.trim();
if (!deployment?.startsWith("anonymous:") || !endpoint || !/^http:\/\/127\.0\.0\.1:\d+$/.test(endpoint)) {
  throw new Error("Refusing fault proof: no anonymous loopback deployment is configured.");
}
if (process.env.CONVEX_DEPLOYMENT && process.env.CONVEX_DEPLOYMENT !== deployment) throw new Error("Refusing conflicting inherited deployment configuration.");
for (const key of ["CONVEX_DEPLOY_KEY", "CONVEX_SELF_HOSTED_URL", "CONVEX_SELF_HOSTED_ADMIN_KEY"]) {
  if (process.env[key] || new RegExp(`^${key}=`, "m").test(envText)) throw new Error(`Refusing fault proof with ${key} configured.`);
}
const local = JSON.parse(await Bun.file(".convex/local/default/config.json").text()) as { deploymentName: string; ports: { cloud: number } };
if (`anonymous:${local.deploymentName}` !== deployment || endpoint !== `http://127.0.0.1:${local.ports.cloud}`) {
  throw new Error("Refusing fault proof: endpoint does not match this worktree's anonymous local state.");
}
// Resolve and statically verify the exact bundle before either CLI invocation can start a backend.
const convexCli = resolvePatchedConvexCli(resolve("."));
const ownerPath = "test-results/convex-ui-integration/repair/local-owner.json";
if (await Bun.file(ownerPath).exists()) throw new Error("Stop the owned dev backend before this isolated CLI proof.");
const occupied = await fetch(endpoint, { signal: AbortSignal.timeout(500) }).then(() => true, () => false);
if (occupied) throw new Error("Refusing fault proof: the local backend port is already occupied.");

function runInternal(functionName: string) {
  const result = spawnSync("bun", [convexCli, "dev", "--run", functionName, "--once", "--typecheck", "disable", "--codegen", "disable"], {
    encoding: "utf8",
    env: { ...process.env, CONVEX_DEPLOYMENT: deployment },
  });
  return { status: result.status, output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}
function returnedCount(output: string) {
  const firstLine = output.replace(/\u001b\[[0-9;]*[A-Za-z]/g, "").trim().split(/\r?\n/)[0];
  if (!firstLine || !/^\d+$/.test(firstLine)) throw new Error("Internal count query did not return its numeric result.");
  return Number(firstLine);
}
const before = runInternal("books:activityCountForTest");
if (before.status !== 0) throw new Error("Could not read local activity count through Convex dev CLI.");
const beforeCount = returnedCount(before.output);
const failure = runInternal("books:createThenFailForTest");
if (failure.status === 0 || !failure.output.includes("Injected test failure after book insert")) {
  throw new Error("Expected failure-after-insert was not observed through Convex dev CLI.");
}
const after = runInternal("books:activityCountForTest");
if (after.status !== 0) throw new Error("Could not read activity count after injected mutation failure.");
const afterCount = returnedCount(after.output);
if (beforeCount !== afterCount) throw new Error(`Rollback failed: activity count changed ${beforeCount} → ${afterCount}.`);
console.log(`PASS real local CLI mutation threw after book insert; activity count stayed ${beforeCount}`);
console.log("PASS retry-key absence is checked through the public API integration run");
