import { readFile } from "node:fs/promises";
import { buildProduction } from "./build-staging.mjs";

const [productionPath, stagingPath, ...extra] = process.argv.slice(2);
if (!productionPath || !stagingPath || extra.length) {
  throw new Error("Usage: node build-production.mjs production-config.json staging-config.json");
}
const [production, staging] = await Promise.all([productionPath, stagingPath].map(async path => {
  return JSON.parse(await readFile(path, "utf8"));
}));
console.log(await buildProduction(production, staging));
