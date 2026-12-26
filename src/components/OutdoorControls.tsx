"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import MaterialIcon from "@/components/MaterialIcon";
import {
  DEFAULT_OUTDOOR_SETTINGS,
  DIMMER_MAX,
  DIMMER_STEP,
  OUTDOOR_STORAGE_KEY,
  adjustDimmer,
  clampDimmer,
  dimmerOpacity,
  parseOutdoorSettings,
  serializeOutdoorSettings,
} from "@/lib/outdoor-settings";

type WakeStatus = "off" | "pending" | "active" | "paused" | "error" | "unsupported";

interface OutdoorControlsProps {
  alertOn: boolean;
  preWarningOn: boolean;
  notifyEnabled: boolean;
}

const PAUSED_MESSAGE =
  "Wachhalten pausiert. Tippe auf „Fortsetzen“, um es wieder einzuschalten.";
const UNSUPPORTED_TITLE = "Dieser Browser unterstützt das Wachhalten des Bildschirms nicht.";

/**
 * Outdoor bar: night mode (red/amber), dimmer, screen wake lock, read-only alert status
 * and a collapse/reopen control. Night mode, dimmer and collapsed state are stored
 * locally; the wake lock only lasts for this page view.
 */
export default function OutdoorControls({
  alertOn,
  preWarningOn,
  notifyEnabled,
}: OutdoorControlsProps) {
  const [hydrated, setHydrated] = useState(false);
  const [night, setNight] = useState(false);
  const [dimmer, setDimmer] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const [wakeStatus, setWakeStatus] = useState<WakeStatus>("off");
  const [wakeMessage, setWakeMessage] = useState<string | null>(null);
  const [wakeSupported, setWakeSupported] = useState<boolean | null>(null);

  const wakeRef = useRef<WakeLockSentinel | null>(null);
  const wakePendingRef = useRef(false);
  const wakeWantedRef = useRef(false);
  const wakeSupportedRef = useRef(false);
  const nightButtonRef = useRef<HTMLButtonElement | null>(null);
  const showButtonRef = useRef<HTMLButtonElement | null>(null);
  const dockToggleRequestedRef = useRef(false);

  // Load saved settings once on the client. The inline script in layout.tsx already
  // applied night mode, dimmer and collapsed state before first paint.
  useEffect(() => {
    let stored = { ...DEFAULT_OUTDOOR_SETTINGS };
    try {
      stored = parseOutdoorSettings(window.localStorage.getItem(OUTDOOR_STORAGE_KEY));
    } catch {
      // localStorage can be blocked (private mode); defaults stay active.
    }
    setNight(stored.night);
    setDimmer(stored.dimmer);
    setCollapsed(stored.collapsed);
    setHydrated(true);

    const supported =
      typeof navigator !== "undefined" &&
      "wakeLock" in navigator &&
      typeof navigator.wakeLock?.request === "function";
    wakeSupportedRef.current = supported;
    setWakeSupported(supported);
    if (!supported) setWakeStatus("unsupported");
  }, []);

  // Apply night mode, dimmer and collapsed state to the document root. Runs only after
  // hydration so the pre-paint attributes from the inline script are not reset to defaults.
  useEffect(() => {
    if (!hydrated) return;
    const root = document.documentElement;
    if (night) root.dataset.night = "true";
    else delete root.dataset.night;
    root.style.setProperty("--dimmer-opacity", String(dimmerOpacity(dimmer)));
    if (collapsed) root.dataset.outdoorCollapsed = "true";
    else delete root.dataset.outdoorCollapsed;
  }, [hydrated, night, dimmer, collapsed]);

  // Persist night mode, dimmer and collapsed state locally (never leaves the device).
  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(
        OUTDOOR_STORAGE_KEY,
        serializeOutdoorSettings({ night, dimmer, collapsed }),
      );
    } catch {
      // Ignore storage errors; controls still work for this page view.
    }
  }, [hydrated, night, dimmer, collapsed]);

  // Keep keyboard focus visible after collapsing or reopening the bar.
  useEffect(() => {
    if (!hydrated || !dockToggleRequestedRef.current) return;
    dockToggleRequestedRef.current = false;
    if (collapsed) showButtonRef.current?.focus();
    else nightButtonRef.current?.focus();
  }, [collapsed, hydrated]);

  const setDockCollapsed = (next: boolean) => {
    dockToggleRequestedRef.current = true;
    setCollapsed(next);
  };

  const acquireWake = useCallback(async (pauseOnFailure: boolean) => {
    if (!wakeSupportedRef.current || wakeRef.current || wakePendingRef.current) return;
    wakePendingRef.current = true;
    setWakeStatus("pending");
    setWakeMessage(null);
    try {
      const sentinel = await navigator.wakeLock.request("screen");
      if (!wakeWantedRef.current) {
        try {
          await sentinel.release();
        } catch {
          // Already released; nothing to do.
        }
        setWakeStatus("off");
        return;
      }
      wakeRef.current = sentinel;
      sentinel.addEventListener("release", () => {
        if (wakeRef.current === sentinel) wakeRef.current = null;
        if (!wakeWantedRef.current) {
          setWakeStatus("off");
          return;
        }
        // Released by the system (for example because the tab became hidden).
        setWakeStatus("paused");
        setWakeMessage(PAUSED_MESSAGE);
      });
      setWakeStatus("active");
    } catch (error) {
      wakeRef.current = null;
      if (pauseOnFailure) {
        setWakeStatus("paused");
        setWakeMessage(PAUSED_MESSAGE);
      } else {
        wakeWantedRef.current = false;
        setWakeStatus("error");
        setWakeMessage(
          error instanceof Error && error.name === "NotAllowedError"
            ? "Der Browser hat das Wachhalten abgelehnt."
            : "Wachhalten war nicht möglich.",
        );
      }
    } finally {
      wakePendingRef.current = false;
    }
  }, []);

  // Release on unmount. When the tab becomes visible again, try to reacquire the lock
  // if the user still wants it. Browsers release wake locks automatically when hidden.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      if (wakeWantedRef.current && !wakeRef.current && wakeSupportedRef.current) {
        void acquireWake(true);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      wakeWantedRef.current = false;
      const sentinel = wakeRef.current;
      wakeRef.current = null;
      if (sentinel) {
        try {
          void sentinel.release().catch(() => {});
        } catch {
          // Ignore release errors during unmount.
        }
      }
    };
  }, [acquireWake]);

  const onWakeClick = () => {
    if (wakeStatus === "active" || wakeStatus === "pending") {
      wakeWantedRef.current = false;
      const sentinel = wakeRef.current;
      wakeRef.current = null;
      if (sentinel) {
        try {
          void sentinel.release().catch(() => {});
        } catch {
          // Ignore release errors; UI switches off anyway.
        }
      }
      setWakeStatus("off");
      setWakeMessage(null);
      return;
    }
    if (wakeSupportedRef.current !== true) {
      setWakeStatus("unsupported");
      return;
    }
    wakeWantedRef.current = true;
    void acquireWake(wakeStatus === "paused");
  };

  const wakePressed = wakeStatus === "active" || wakeStatus === "pending";
  let wakeLong = "Bildschirm wach halten";
  let wakeShort = "Wach halten";
  if (wakeSupported === false) {
    wakeLong = "Nicht verfügbar";
    wakeShort = "Nicht verfügbar";
  } else if (wakeStatus === "pending") {
    wakeLong = "Wird gehalten …";
    wakeShort = "Startet …";
  } else if (wakeStatus === "active") {
    wakeLong = "Bildschirm bleibt an";
    wakeShort = "Bleibt an";
  } else if (wakeStatus === "paused") {
    wakeLong = "Fortsetzen";
    wakeShort = "Fortsetzen";
  } else if (wakeStatus === "error") {
    wakeLong = "Erneut versuchen";
    wakeShort = "Erneut versuchen";
  }

  return (
    <>
      <aside
        className="outdoor-dock"
        id="outdoor-dock"
        hidden={collapsed}
        aria-label="Outdoor-Bedienung"
        data-outdoor-dock
      >
        <button
          ref={nightButtonRef}
          type="button"
          className="outdoor-toggle outdoor-night"
          aria-pressed={night}
          onClick={() => setNight((value) => !value)}
          data-outdoor-night-toggle
        >
          <span className="outdoor-indicator" aria-hidden="true" />
          <span>Nachtmodus</span>
        </button>

        <div className="outdoor-dimmer" role="group" aria-label="Dimmer">
          <span className="outdoor-dimmer-label">Dimmer</span>
          <button
            type="button"
            className="icon-btn outdoor-step"
            onClick={() => setDimmer((value) => adjustDimmer(value, -DIMMER_STEP))}
            disabled={dimmer <= 0}
            aria-label="Dimmer dunkler"
            data-outdoor-dimmer-down
          >
            <MaterialIcon name="remove" />
          </button>
          <input
            type="range"
            min={0}
            max={DIMMER_MAX}
            step={DIMMER_STEP}
            value={dimmer}
            onChange={(event) => setDimmer(clampDimmer(Number(event.target.value)))}
            aria-label="Dimmung in Prozent"
            aria-valuetext={`${dimmer} Prozent`}
            data-outdoor-dimmer-range
          />
          <button
            type="button"
            className="icon-btn outdoor-step"
            onClick={() => setDimmer((value) => adjustDimmer(value, DIMMER_STEP))}
            disabled={dimmer >= DIMMER_MAX}
            aria-label="Dimmer heller"
            data-outdoor-dimmer-up
          >
            <MaterialIcon name="add" />
          </button>
          <output className="outdoor-dimmer-value" data-outdoor-dimmer-value>
            {dimmer} %
          </output>
        </div>

        <button
          type="button"
          className="outdoor-toggle outdoor-wake"
          aria-pressed={wakePressed}
          aria-label="Bildschirm wach halten"
          onClick={onWakeClick}
          disabled={wakeSupported === false}
          title={wakeSupported === false ? UNSUPPORTED_TITLE : undefined}
          data-outdoor-wake-toggle
          data-wake-status={wakeStatus}
        >
          <span className="outdoor-indicator" aria-hidden="true" />
          <span className="outdoor-label-long">{wakeLong}</span>
          <span className="outdoor-label-short">{wakeShort}</span>
        </button>

        <button
          type="button"
          className="icon-btn outdoor-hide"
          onClick={() => setDockCollapsed(true)}
          aria-label="Outdoor-Leiste ausblenden"
          aria-controls="outdoor-dock"
          aria-expanded={!collapsed}
          title="Outdoor-Leiste ausblenden"
          data-outdoor-hide
        >
          <MaterialIcon name="expand_more" />
        </button>

        <div className="outdoor-status" data-outdoor-alert-status>
          <span className="outdoor-status-item">
            <span className={`outdoor-status-dot${alertOn ? " on" : ""}`} aria-hidden="true" />
            Beobachtungsalarm {alertOn ? "an" : "aus"}
          </span>{" "}
          <span className="outdoor-status-item">
            <span
              className={`outdoor-status-dot${preWarningOn ? " on" : ""}`}
              aria-hidden="true"
            />
            Bz-Vorwarnung {preWarningOn ? "an" : "aus"}
          </span>
          {notifyEnabled ? (
            <>
              {" "}
              <span className="outdoor-status-extra">Systemhinweis an</span>
            </>
          ) : null}
        </div>

        {wakeMessage ? (
          <p className="outdoor-msg" role="status" data-outdoor-wake-message>
            {wakeMessage}
          </p>
        ) : null}
      </aside>

      <button
        ref={showButtonRef}
        type="button"
        className="outdoor-show"
        hidden={!collapsed}
        onClick={() => setDockCollapsed(false)}
        aria-controls="outdoor-dock"
        aria-expanded={!collapsed}
        data-outdoor-show
      >
        <MaterialIcon name="expand_less" />
        <span>Outdoor-Leiste einblenden</span>
      </button>
    </>
  );
}
