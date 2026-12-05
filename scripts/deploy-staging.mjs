import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stagePagesAssets } from "./pages-assets.mjs";
import {
  readStagingConfig,
  requireStagingConfirmation,
  requireStagingDatabaseId,
  stagingWranglerConfigPath,
} from "./staging-config.mjs";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const wranglerEntry = resolve(projectRoot, "node_modules", "wrangler", "bin", "wrangler.js");
const projectName = "tama-tunas-toyota-staging";
const configPath = stagingWranglerConfigPath(projectRoot);
const stagingDirectory = `.wrangler/staging-pages-assets-${process.pid}-${randomUUID()}`;
const stagingPath = resolve(projectRoot, stagingDirectory);

if (process.version !== "v22.23.5") {
  throw new Error(`Use Node.js 22.23.5 for staging deployment; found ${process.version}.`);
}
requireStagingConfirmation(process.env, "CONFIRM_STAGING_DEPLOY");
const { databaseId } = readStagingConfig(configPath);
requireStagingDatabaseId(process.env, databaseId);

let child;
let exitCode = 1;
let stagingCreated = false;
try {
  await mkdir(resolve(projectRoot, ".wrangler"), { recursive: true });
  stagingCreated = true;
  await stagePagesAssets(projectRoot, stagingPath);
  child = spawn(process.execPath, [
    wranglerEntry,
    "pages",
    "deploy",
    stagingDirectory,
    "--project-name",
    projectName,
    "--branch",
    "staging",
  ], { cwd: projectRoot, stdio: "inherit" });

  const forwardSignal = (signal) => child.kill(signal);
  const onInterrupt = () => forwardSignal("SIGINT");
  const onTerminate = () => forwardSignal("SIGTERM");
  process.once("SIGINT", onInterrupt);
  process.once("SIGTERM", onTerminate);
  try {
    exitCode = await new Promise((resolveExit, reject) => {
      child.once("error", reject);
      child.once("exit", (code, signal) => {
        resolveExit(code ?? (signal === "SIGINT" ? 130 : signal === "SIGTERM" ? 143 : 1));
      });
    });
  } finally {
    process.off("SIGINT", onInterrupt);
    process.off("SIGTERM", onTerminate);
  }
} finally {
  if (stagingCreated) await rm(stagingPath, { recursive: true, force: true });
}

process.exitCode = exitCode;
