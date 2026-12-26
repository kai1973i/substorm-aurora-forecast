/**
 * Automatische Version nach Aufwand für den Pages-Deploy.
 * Reine Rechenregeln; Git-Zugriff und Dateien liegen in scripts/bump-version.mts.
 */
export type VersionBump = "none" | "patch" | "minor" | "major";

export interface ChangedFile {
  path: string;
  added: number;
  deleted: number;
}

export const MINOR_AFTER_LINES = 100;
export const MAJOR_AFTER_LINES = 1000;

const COUNTED_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".mts",
  ".cjs",
  ".css",
  ".md",
  ".yml",
  ".yaml",
]);

/**
 * Counts hand-written code, styles, workflows, docs and package.json.
 * Generated data, models, lockfiles, declaration files and binaries do not count.
 */
export function countsTowardVersionEffort(path: string): boolean {
  const normalized = path.replace(/\\/g, "/").replace(/^\.\//, "");
  const name = normalized.split("/").pop() ?? "";
  if (name === "package-lock.json" || name === "next-env.d.ts" || name.endsWith(".d.ts")) {
    return false;
  }
  if (name === "package.json") return true;
  const dot = name.lastIndexOf(".");
  return dot > 0 && COUNTED_EXTENSIONS.has(name.slice(dot).toLowerCase());
}

export function effortLines(files: readonly ChangedFile[]): number {
  let total = 0;
  for (const file of files) {
    if (countsTowardVersionEffort(file.path)) {
      total += Math.max(0, file.added) + Math.max(0, file.deleted);
    }
  }
  return total;
}

/** SEVERE markers: "BREAKING CHANGE" in the body or "type(scope)!:" in the subject. */
export function hasBreakingChange(messages: string): boolean {
  return /BREAKING[ -]CHANGE|^[A-Za-z][A-Za-z0-9-]*(?:\([^)\n]+\))?!:/im.test(messages);
}

export function classifyVersionBump(effort: number, breaking = false): VersionBump {
  if (breaking || effort >= MAJOR_AFTER_LINES) return "major";
  if (effort >= MINOR_AFTER_LINES) return "minor";
  if (effort > 0) return "patch";
  return "none";
}

/** A version already changed in this push is an explicit release and is kept. */
export function autoBumpAllowed(previousVersion: string | null, currentVersion: string): boolean {
  return previousVersion === null || previousVersion.trim() === currentVersion.trim();
}

export function bumpVersion(version: string, bump: VersionBump): string {
  if (bump === "none") return version.trim();
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/.exec(version.trim());
  if (!match) throw new Error(`Ungültige SemVer-Version: ${version}`);
  let major = Number(match[1]);
  let minor = Number(match[2]);
  let patch = Number(match[3]);
  if (bump === "major") {
    major += 1;
    minor = 0;
    patch = 0;
  } else if (bump === "minor") {
    minor += 1;
    patch = 0;
  } else {
    patch += 1;
  }
  return `${major}.${minor}.${patch}`;
}
