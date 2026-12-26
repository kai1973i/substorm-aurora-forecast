"use client";

import { useEffect, useState } from "react";
import MaterialIcon from "@/components/MaterialIcon";
import { APP_BUILD, APP_BUILD_TIME, APP_VERSION, formatBuildId } from "@/lib/app-version";
import {
  isNewerPwaVersion,
  parsePwaVersionInfo,
  pwaVersionUrl,
  type PwaVersionInfo,
} from "@/lib/pwa-update";

const CHECK_INTERVAL_MS = 15 * 60_000;
const CURRENT_INFO: PwaVersionInfo = {
  version: APP_VERSION,
  build: APP_BUILD,
  builtAt: APP_BUILD_TIME,
};

/** True only in the installed standalone app, including iOS home-screen web apps. */
function isInstalledStandalone(): boolean {
  if (typeof window === "undefined") return false;
  if (window.matchMedia?.("(display-mode: standalone)").matches) return true;
  return (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/**
 * Checks the same-origin static version.json while the installed PWA is open.
 * Shows a single reload hint when a newer build exists. Silent on errors and
 * inactive in normal browser tabs; no service worker, push service or storage.
 */
export default function PwaUpdateNotice() {
  const [update, setUpdate] = useState<PwaVersionInfo | null>(null);
  const [reloading, setReloading] = useState(false);

  useEffect(() => {
    if (!isInstalledStandalone()) return;
    let cancelled = false;
    let inFlight = false;

    const check = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        const response = await fetch(`${pwaVersionUrl()}?t=${Date.now()}`, {
          cache: "no-store",
          headers: { Accept: "application/json" },
        });
        if (!response.ok) return;
        const remote = parsePwaVersionInfo(await response.json());
        if (!cancelled && remote && isNewerPwaVersion(remote, CURRENT_INFO)) {
          setUpdate(remote);
        }
      } catch {
        // Offline or missing file: stay silent and retry on the next check.
      } finally {
        inFlight = false;
      }
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };

    void check();
    const timer = window.setInterval(() => void check(), CHECK_INTERVAL_MS);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onVisible);
    };
  }, []);

  if (!update) return null;

  const reload = () => {
    setReloading(true);
    try {
      const target = new URL(window.location.href);
      target.searchParams.set("reload", update.build.slice(0, 7) || "new");
      window.location.replace(target.toString());
    } catch {
      window.location.reload();
    }
  };

  return (
    <aside
      className="pwa-update-notice"
      role="status"
      aria-live="polite"
      aria-label="Neue Version verfügbar"
      data-pwa-update-notice
      data-pwa-update-version={update.version}
      data-pwa-update-build={update.build}
    >
      <p>
        <strong>Neue Version verfügbar:</strong> Version {update.version} · Build{" "}
        {formatBuildId(update.build)}
      </p>
      <button
        type="button"
        className="btn-with-icon pwa-update-reload"
        onClick={reload}
        disabled={reloading}
        data-pwa-update-reload
      >
        <MaterialIcon name="refresh" />
        {reloading ? "Wird neu geladen …" : "Neu laden"}
      </button>
    </aside>
  );
}
