"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import MaterialIcon from "@/components/MaterialIcon";
import { signedAngleDeg } from "@/lib/local-sky";

type CompassState =
  | "off"
  | "starting"
  | "waiting"
  | "active"
  | "no-sensor"
  | "denied"
  | "unsupported";

interface CompassGuideProps {
  targetBearingDeg: number;
  directionWord: string;
}

function norm360(value: number): number {
  return ((value % 360) + 360) % 360;
}

function headingFromEvent(event: DeviceOrientationEvent): number | null {
  const webkit = event as DeviceOrientationEvent & { webkitCompassHeading?: number };
  if (typeof webkit.webkitCompassHeading === "number" && Number.isFinite(webkit.webkitCompassHeading)) {
    return norm360(webkit.webkitCompassHeading);
  }
  if (event.absolute === true && typeof event.alpha === "number" && Number.isFinite(event.alpha)) {
    return norm360(360 - event.alpha);
  }
  return null;
}

/**
 * Optional browser compass: compares the current device heading with the coarse
 * oval direction. Needs a device with magnetometer and a user click; desktop browsers
 * usually deliver no compass values and show a clear message instead.
 */
export default function CompassGuide({ targetBearingDeg, directionWord }: CompassGuideProps) {
  const [state, setState] = useState<CompassState>("off");
  const [heading, setHeading] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const waitTimerRef = useRef<number | null>(null);

  const clearWaitTimer = useCallback(() => {
    if (waitTimerRef.current !== null) {
      window.clearTimeout(waitTimerRef.current);
      waitTimerRef.current = null;
    }
  }, []);

  const onOrientation = useCallback(
    (event: DeviceOrientationEvent) => {
      const value = headingFromEvent(event);
      if (value === null) return;
      clearWaitTimer();
      setHeading(value);
      setError(null);
      setState("active");
    },
    [clearWaitTimer],
  );

  const stop = useCallback(() => {
    clearWaitTimer();
    window.removeEventListener("deviceorientation", onOrientation);
    (window as unknown as EventTarget).removeEventListener(
      "deviceorientationabsolute",
      onOrientation as EventListener,
    );
    setHeading(null);
    setError(null);
    setState("off");
  }, [clearWaitTimer, onOrientation]);

  useEffect(
    () => () => {
      clearWaitTimer();
      window.removeEventListener("deviceorientation", onOrientation);
      (window as unknown as EventTarget).removeEventListener(
        "deviceorientationabsolute",
        onOrientation as EventListener,
      );
    },
    [clearWaitTimer, onOrientation],
  );

  const start = useCallback(async () => {
    if (typeof window === "undefined" || !("DeviceOrientationEvent" in window)) {
      setState("unsupported");
      setError("Dieser Browser bietet keinen Geräte-Kompass. Nutze die Gradangabe und einen Kompass oder eine Karten-App.");
      return;
    }
    setState("starting");
    setError(null);
    setHeading(null);
    try {
      const ctor = window.DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<"granted" | "denied">;
      };
      if (typeof ctor.requestPermission === "function") {
        const permission = await ctor.requestPermission();
        if (permission !== "granted") {
          setState("denied");
          setError("Der Kompass wurde nicht freigegeben. Du kannst die Gradangabe mit einem Kompass oder einer Karten-App nutzen.");
          return;
        }
      }
    } catch {
      setState("denied");
      setError("Der Kompass konnte nicht gestartet werden. Du kannst die Gradangabe mit einem Kompass oder einer Karten-App nutzen.");
      return;
    }
    window.addEventListener("deviceorientation", onOrientation);
    (window as unknown as EventTarget).addEventListener(
      "deviceorientationabsolute",
      onOrientation as EventListener,
    );
    setState("waiting");
    waitTimerRef.current = window.setTimeout(() => {
      waitTimerRef.current = null;
      window.removeEventListener("deviceorientation", onOrientation);
      (window as unknown as EventTarget).removeEventListener(
        "deviceorientationabsolute",
        onOrientation as EventListener,
      );
      setError("Kein Kompasswert empfangen. Auf Desktop-Geräten gibt es meist keinen Kompass; nutze die Gradangabe mit einem Kompass oder einer Karten-App.");
      setState("no-sensor");
    }, 3000);
  }, [onOrientation]);

  const running = state === "starting" || state === "waiting" || state === "active";
  const delta = heading !== null ? signedAngleDeg(heading, targetBearingDeg) : null;
  let instruction = "";
  if (delta !== null) {
    const absolute = Math.abs(delta);
    if (absolute <= 15) instruction = "Passt: Du schaust in Richtung Oval.";
    else
      instruction = `${Math.round(absolute)}° nach ${delta > 0 ? "rechts" : "links"} drehen.`;
  }

  return (
    <div
      className="compass-guide"
      data-compass-state={state}
      data-compass-heading={heading === null ? "" : String(Math.round(heading))}
      data-compass-delta={delta === null ? "" : String(Math.round(delta))}
    >
      <div className="compass-actions">
        {running ? (
          <button type="button" className="compass-btn" onClick={stop}>
            Kompass aus
          </button>
        ) : (
          <button
            type="button"
            className="compass-btn"
            onClick={() => void start()}
            disabled={state === "unsupported"}
          >
            {state === "unsupported"
              ? "Kompass nicht verfügbar"
              : state === "denied" || state === "no-sensor"
                ? "Kompass erneut starten"
                : "Kompass starten"}
          </button>
        )}
      </div>
      {state === "starting" || state === "waiting" ? (
        <p className="compass-msg muted" role="status">
          Kompass wird gestartet … Halte das Gerät flach und drehe es langsam.
        </p>
      ) : null}
      {error ? (
        <p className="compass-msg" role="status">
          {error}
        </p>
      ) : null}
      {heading !== null && delta !== null ? (
        <div className="compass-readout" role="status" aria-live="polite">
          <span
            className="compass-arrow"
            style={{ transform: `rotate(${Math.round(delta)}deg)` }}
            aria-hidden="true"
          >
            <MaterialIcon name="navigation" />
          </span>
          <div>
            <div className="compass-heading">
              Dein Blick: {Math.round(heading)}° · Ziel: {Math.round(norm360(targetBearingDeg))}°{" "}
              {directionWord}
            </div>
            <div className="compass-instruction">{instruction}</div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
