/**
 * Erhöht package.json und package-lock.json nach dem Aufwand eines Push-Bereichs.
 * Aufruf:
 *   node --experimental-strip-types scripts/bump-version.mts \
 *     --before <sha> --after <sha> [--dry-run]
 *
 * Schreibt bump, version und effort nach $GITHUB_OUTPUT, wenn gesetzt.
 * Eine in diesem Push bereits geänderte package.json-Version bleibt unverändert.
 * Führt selbst keinen Git-Commit und keinen Push aus.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  autoBumpAllowed,
  bumpVersion,
  classifyVersionBump,
  effortLines,
  hasBreakingChange,
  type ChangedFile,
} from "../src/lib/version-bump.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
function valueOf(flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
}

const before = valueOf("--before");
const after = valueOf("--after");
const dryRun = args.includes("--dry-run");
if (!before || !after) {
  console.error(
    "Aufruf: node --experimental-strip-types scripts/bump-version.mts --before <sha> --after <sha> [--dry-run]",
  );
  process.exit(1);
}

function git(gitArgs: string[]): string {
  return execFileSync("git", gitArgs, { cwd: root, encoding: "utf8" });
}

for (const sha of [before, after]) {
  try {
    execFileSync("git", ["cat-file", "-e", `${sha}^{commit}`], { cwd: root, stdio: "ignore" });
  } catch {
    console.error(`Commit ${sha} nicht gefunden; bitte die vollständige Git-Historie auschecken.`);
    process.exit(1);
  }
}

const numstat = git(["diff", "--numstat", "--no-renames", before, after]).trim();
const files: ChangedFile[] = numstat
  ? numstat
      .split("\n")
      .map((line) => {
        const [addedRaw, deletedRaw, ...pathParts] = line.split("\t");
        return {
          path: pathParts.join("\t"),
          added: addedRaw === "-" ? 0 : Number(addedRaw),
          deleted: deletedRaw === "-" ? 0 : Number(deletedRaw),
        };
      })
      .filter((file) => Number.isFinite(file.added) && Number.isFinite(file.deleted))
  : [];

const messages = git(["log", "--format=%B", `${before}..${after}`]);
const effort = effortLines(files);
const breaking = hasBreakingChange(messages);

const pkgPath = resolve(root, "package.json");
const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { version?: unknown };
if (typeof pkg.version !== "string") {
  console.error("package.json enthält keine Version.");
  process.exit(1);
}
let previousVersion: string | null = null;
try {
  const previousPkg = JSON.parse(git(["show", `${before}:package.json`])) as { version?: unknown };
  if (typeof previousPkg.version === "string") previousVersion = previousPkg.version;
} catch {
  // Kein package.json im Basiscommit: normale automatische Erhöhung.
}
const manualRelease = !autoBumpAllowed(previousVersion, pkg.version);
const bump = manualRelease ? "none" : classifyVersionBump(effort, breaking);
const nextVersion = bump === "none" ? pkg.version.trim() : bumpVersion(pkg.version, bump);

console.log(
  `Aufwand: ${effort} Zeilen${breaking ? " (Breaking Change)" : ""} → ${bump}` +
    (manualRelease
      ? `; Version in package.json bereits auf ${pkg.version.trim()} gesetzt, keine automatische Erhöhung.`
      : nextVersion === pkg.version.trim()
        ? `; Version bleibt ${pkg.version.trim()}.`
        : `; Version ${pkg.version.trim()} → ${nextVersion}.`),
);

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `bump=${bump}\nversion=${nextVersion}\neffort=${effort}\n`,
  );
}

if (!dryRun && bump !== "none" && nextVersion !== pkg.version.trim()) {
  execFileSync("npm", ["version", nextVersion, "--no-git-tag-version", "--allow-same-version"], {
    cwd: root,
    stdio: ["ignore", "ignore", "inherit"],
  });
}
