import type { NextConfig } from "next";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
const isPages = process.env.GITHUB_PAGES === "true";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  allowedDevOrigins: ["*.freebuff.site", "**.freebuff.site", "*.agent37.app", "**.agent37.app"],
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
