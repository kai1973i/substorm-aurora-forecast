"use client";

import { useEffect, useMemo, useState } from "react";
import type { AuroralOval } from "@/lib/auroral-oval";
import {
  computeLocalSky,
  isValidCoordinates,
  type LocalSkyResult,
} from "@/lib/local-sky";

export type OvalWithTime = AuroralOval & { earthTime: string };

export interface LocalConditionsState {
  latText: string;
  lonText: string;
  setLatText: (value: string) => void;
  setLonText: (value: string) => void;
  lat: number;
  lon: number;
  valid: boolean;
  geoError: string | null;
  geoLoading: boolean;
  locate: () => void;
  cloud: number | null;
  cloudError: string | null;
  cloudLoading: boolean;
  nowMs: number;
  result: LocalSkyResult | null;
  oval: OvalWithTime | null;
}

function parseCoordinate(text: string): number {
  return Number(text.replace(",", "."));
}

/**
 * Shared local conditions for the Live tab: location inputs, browser geolocation,
 * current cloud cover (Open-Meteo) and local sky geometry. Used by both the quick
 * status at the top and the "Lokale Sichtbarkeit" card below, so both show the same
 * place, darkness and cloud values.
 */
export function useLocalConditions(oval: OvalWithTime | null): LocalConditionsState {
  // Same default as before: Helsinki area. The user can enter coordinates or use GPS.
  const [latText, setLatText] = useState("60.17");
  const [lonText, setLonText] = useState("24.94");
  const [geoError, setGeoError] = useState<string | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);
  const [cloud, setCloud] = useState<number | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [cloudLoading, setCloudLoading] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const lat = parseCoordinate(latText);
  const lon = parseCoordinate(lonText);
  const valid = isValidCoordinates(lat, lon);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!valid) {
      setCloud(null);
      setCloudError(null);
      setCloudLoading(false);
      return;
    }
    const controller = new AbortController();
    setCloud(null);
    setCloudError(null);
    setCloudLoading(true);
    fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=cloud_cover&timezone=UTC`,
      { signal: controller.signal },
    )
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<{ current?: { cloud_cover?: number } }>;
      })
      .then((json) => {
        const c = json.current?.cloud_cover;
        if (typeof c === "number" && Number.isFinite(c)) {
          setCloud(c);
          setCloudLoading(false);
        } else {
          throw new Error("Keine Bewölkung in der Antwort");
        }
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        setCloud(null);
        setCloudLoading(false);
        setCloudError(e instanceof Error ? e.message : "Unbekannter Fehler");
      });
    return () => controller.abort();
  }, [lat, lon, valid]);

  const locate = () => {
    if (!("geolocation" in navigator)) {
      setGeoError("Standortbestimmung wird von diesem Browser nicht unterstützt.");
      return;
    }
    setGeoLoading(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatText(pos.coords.latitude.toFixed(3));
        setLonText(pos.coords.longitude.toFixed(3));
        setGeoLoading(false);
      },
      (err) => {
        setGeoError(
          err.code === err.PERMISSION_DENIED
            ? "Standort nicht freigegeben. Bitte Breite und Länge unten eingeben."
            : "Standort konnte nicht bestimmt werden. Bitte Breite und Länge unten eingeben.",
        );
        setGeoLoading(false);
      },
      { timeout: 10_000, maximumAge: 300_000 },
    );
  };

  const result = useMemo(
    () => (valid ? computeLocalSky(lat, lon, nowMs, oval) : null),
    [valid, lat, lon, nowMs, oval],
  );

  return {
    latText,
    lonText,
    setLatText,
    setLonText,
    lat,
    lon,
    valid,
    geoError,
    geoLoading,
    locate,
    cloud,
    cloudError,
    cloudLoading,
    nowMs,
    result,
    oval,
  };
}
