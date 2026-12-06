import { access, readFile } from "node:fs/promises";

const requiredFiles = [
  "README.md",
  "package.json",
  "pnpm-workspace.yaml",
  "turbo.json",
  "docs/engineering/IMPLEMENTATION-PLAN.md",
  "docs/architecture/SYSTEM-OVERVIEW.md",
  "docs/security/SECURITY-BASELINE.md"
];

for (const file of requiredFiles) {
  await access(new URL(`../${file}`, import.meta.url));
}

const pkg = JSON.parse(
  await readFile(new URL("../package.json", import.meta.url), "utf8")
);

if (pkg.name !== "hookd" || pkg.private !== true) {
  throw new Error("Root package metadata is invalid.");
}

console.log("Repository structure and root package metadata are valid.");
