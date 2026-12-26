/**
 * App version info. Values come from next.config.ts (SemVer from package.json and
 * the commit as build ID); the fallbacks apply only outside the Next build, e.g.
 * in unit tests.
 */
const rawVersion = process.env.NEXT_PUBLIC_APP_VERSION ?? "";
const rawBuild = process.env.NEXT_PUBLIC_BUILD_ID ?? "";
const rawBuildTime = process.env.NEXT_PUBLIC_BUILD_TIME ?? "";
const BUILD_HASH = /^[0-9a-f]{7,40}$/i;

/** Shortens a commit hash to 7 characters; anything else is a local build. */
export function formatBuildId(build: string): string {
  const trimmed = build.trim();
  return BUILD_HASH.test(trimmed) ? trimmed.slice(0, 7).toLowerCase() : "lokal";
}

export function formatAppVersion(version: string, build: string): string {
  return `Version ${version} · Build ${formatBuildId(build)}`;
}

export const APP_VERSION = rawVersion.trim() || "0.0.0-dev";
export const APP_BUILD = rawBuild.trim() || "local";
export const APP_BUILD_TIME = rawBuildTime.trim() || "1970-01-01T00:00:00.000Z";
export const APP_BUILD_TITLE = BUILD_HASH.test(APP_BUILD)
  ? `Commit ${APP_BUILD}`
  : "Lokaler Build ohne Commit-Kennung";
export const APP_VERSION_LABEL = formatAppVersion(APP_VERSION, APP_BUILD);
