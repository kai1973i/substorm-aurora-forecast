export interface PwaVersionInfo {
  version: string;
  build: string;
  builtAt: string;
}

/** Validates the static version.json payload; invalid or partial files are ignored. */
export function parsePwaVersionInfo(raw: unknown): PwaVersionInfo | null {
  if (typeof raw !== "object" || raw === null) return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.version !== "string" || value.version.trim() === "") return null;
  if (typeof value.build !== "string" || value.build.trim() === "") return null;
  if (typeof value.builtAt !== "string" || !Number.isFinite(Date.parse(value.builtAt))) return null;
  return {
    version: value.version.trim(),
    build: value.build.trim(),
    builtAt: value.builtAt,
  };
}

function compareSemver(a: string, b: string): number {
  const parse = (text: string) => {
    const [core, pre = ""] = text.trim().split("-", 2);
    const parts = core.split(".").map((part) => Number(part));
    return { parts: parts.every(Number.isFinite) ? parts : [0, 0, 0], pre };
  };
  const left = parse(a);
  const right = parse(b);
  for (let i = 0; i < 3; i++) {
    const diff = (left.parts[i] ?? 0) - (right.parts[i] ?? 0);
    if (diff !== 0) return diff < 0 ? -1 : 1;
  }
  if (left.pre === right.pre) return 0;
  if (!left.pre) return 1;
  if (!right.pre) return -1;
  return left.pre < right.pre ? -1 : 1;
}

/**
 * A remote build counts as newer only if its build time is later. This keeps a
 * stale cached version.json from prompting while the open build is already newer.
 */
export function isNewerPwaVersion(remote: PwaVersionInfo, current: PwaVersionInfo): boolean {
  if (remote.version === current.version && remote.build === current.build) return false;
  const remoteMs = Date.parse(remote.builtAt);
  const currentMs = Date.parse(current.builtAt);
  if (Number.isFinite(remoteMs) && Number.isFinite(currentMs) && remoteMs !== currentMs) {
    return remoteMs > currentMs;
  }
  return compareSemver(remote.version, current.version) > 0;
}

/** Same-origin static file; works at the root and under the GitHub Pages base path. */
export function pwaVersionUrl(): string {
  const basePath = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/$/, "");
  return `${basePath}/version.json`;
}
