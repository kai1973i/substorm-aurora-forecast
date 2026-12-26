import { APP_BUILD, APP_BUILD_TIME, APP_VERSION } from "@/lib/app-version";

export const dynamic = "force-static";

/** Static deployment fingerprint used by the installed PWA to detect a newer build. */
export function GET() {
  return Response.json({
    version: APP_VERSION,
    build: APP_BUILD,
    builtAt: APP_BUILD_TIME,
  });
}
