import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { buildStaging } from "../auth-preview/build-staging.mjs";

const value = process.env.MEDSTEP_STAGING_CONFIG;
if (!value) throw new Error("Set MEDSTEP_STAGING_CONFIG in the Cloudflare build environment.");
const settings = JSON.parse(value);
if (settings.origin !== "https://medstep-staging.zeynmuhammed97.workers.dev" || !settings.library) {
  throw new Error("This command only deploys the MedStep staging Worker with its library enabled.");
}
const config = await buildStaging(settings);
const worker = JSON.parse(await readFile(config, "utf8"));
if (worker.name !== "medstep-staging") throw new Error("Unexpected Cloudflare Worker name.");
const args = ["--yes", "wrangler@4.173.1", "deploy", "--config", config, "--name", worker.name, "--keep-vars",
  "--message", "MedStep staging · " + (process.env.WORKERS_CI_COMMIT_SHA?.slice(0, 12) || "release")];
if (process.argv.includes("--dry-run")) args.push("--dry-run");
const result = spawnSync("npx", args, { stdio: "inherit" });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
