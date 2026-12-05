import { cp, mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const staticFiles = [
  "index.html",
  "styles.css",
  "app.js",
  "reviews.js",
  "about.html",
  "about.css",
  "about.js",
  "spec.html",
  "spec.css",
  "spec.js",
  "admin.html",
  "admin.css",
  "admin.js",
  "COPYRIGHT.md",
  "_headers",
  "robots.txt",
  "sitemap.xml",
];

export async function stagePagesAssets(projectRoot, stagingPath) {
  await mkdir(stagingPath, { recursive: true });
  for (const file of staticFiles) {
    await cp(resolve(projectRoot, file), resolve(stagingPath, file));
  }
  for (const directory of ["assets", "data"]) {
    await cp(resolve(projectRoot, directory), resolve(stagingPath, directory), { recursive: true });
  }
}
