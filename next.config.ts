import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { NextConfig } from "next";

const pkg = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")) as {
  version?: unknown;
};
if (typeof pkg.version !== "string" || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(pkg.version)) {
  throw new Error("package.json braucht eine SemVer-Version, zum Beispiel 1.0.0.");
}

// GitHub Actions provides GITHUB_SHA; local builds have no commit ID.
const rawBuildId = (process.env.GITHUB_SHA ?? process.env.NEXT_PUBLIC_BUILD_ID ?? "").trim();
const buildId = /^[0-9a-f]{7,40}$/i.test(rawBuildId) ? rawBuildId : "local";

const buildTime = new Date().toISOString();
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
const isPages = process.env.GITHUB_PAGES === "true";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  allowedDevOrigins: ["*.freebuff.site", "**.freebuff.site", "*.agent37.app", "**.agent37.app"],
  env: {
    NEXT_PUBLIC_APP_VERSION: pkg.version,
    NEXT_PUBLIC_BUILD_ID: buildId,
    NEXT_PUBLIC_BUILD_TIME: buildTime,
  },
  ...(isPages
    ? {
        output: "export" as const,
        basePath,
        // GitHub Pages serves /path/index.html; emit directories instead of /path.html.
        trailingSlash: true,
        images: { unoptimized: true },
      }
    : {}),
};

export default nextConfig;
