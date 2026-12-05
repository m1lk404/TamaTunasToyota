import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, unlink, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stagePagesAssets } from "./pages-assets.mjs";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const localConfigPath = resolve(projectRoot, "wrangler.local.jsonc");
const standardConfigPath = resolve(projectRoot, "wrangler.jsonc");
const wranglerEntry = resolve(projectRoot, "node_modules", "wrangler", "bin", "wrangler.js");
const stagingDirectory = `.wrangler/local-pages-assets-${process.pid}-${randomUUID()}`;
const stagingPath = resolve(projectRoot, stagingDirectory);
if (process.version !== "v22.23.5") {
  throw new Error(`Use Node.js 22.23.5 for local Pages development; found ${process.version}.`);
}
let createdConfig = false;
let createdStaging = false;
let exitCode = 1;
let child;

try {
  const config = JSON.parse(await readFile(localConfigPath, "utf8"));
  try {
    await readFile(standardConfigPath);
    throw new Error("A root wrangler.jsonc already exists; local startup will not overwrite it.");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  await mkdir(resolve(projectRoot, ".wrangler"), { recursive: true });
  createdStaging = true;
  await stagePagesAssets(projectRoot, stagingPath);

  config.pages_build_output_dir = `./${stagingDirectory}`;
  await writeFile(standardConfigPath, `${JSON.stringify(config, null, 2)}\n`, { flag: "wx" });
  createdConfig = true;

  child = spawn(process.execPath, [
    wranglerEntry,
    "pages",
    "dev",
    stagingDirectory,
    ...process.argv.slice(2),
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
  if (createdConfig) await unlink(standardConfigPath);
  if (createdStaging) await rm(stagingPath, { recursive: true, force: true });
}

process.exitCode = exitCode;
