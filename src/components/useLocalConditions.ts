"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AuroralOval } from "@/lib/auroral-oval";
import {
  computeLocalSky,
  isValidCoordinates,
  type LocalSkyResult,
} from "@/lib/local-sky";
import {
  computeNightWindows,
  type HourlyWeatherPoint,
  type NightWindowsResult,
} from "@/lib/night-windows";
import { classifyOvalPosition, type OvalPosition } from "@/lib/oval-position";
import { computeOvalReach, type OvalReachResult } from "@/lib/oval-threshold";
import {
  PLACES_STORAGE_KEY,
  addPlace as addPlacePure,
  createPlacesState,
  parsePlacesState,
  removePlace as removePlacePure,
  selectPlace as selectPlacePure,
  serializePlacesState,
  type PlacesState,
  type SavedPlace,
} from "@/lib/places";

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
  /** Current Open-Meteo values (null when unavailable). */
  apparentTempC: number | null;
  windKmh: number | null;
  precipMm: number | null;
  /** Hourly Open-Meteo values for the clear/dark photography windows. */
  weatherHourly: HourlyWeatherPoint[];
  nowMs: number;
  result: LocalSkyResult | null;
  /** Plain-language position of the location relative to the northern oval. */
  ovalPosition: OvalPosition | null;
  /** Model-AL thresholds at which diffuse light and main oval reach the place (approximation). */
  ovalReach: OvalReachResult | null;
  /** Clear, astronomically dark photography windows for the next 48 h. */
  nightWindows: NightWindowsResult | null;
  oval: OvalWithTime | null;
  /** Saved places (max 5) and quick switching; stored only in localStorage. */
  places: SavedPlace[];
  activePlaceId: string | null;
  selectPlace: (id: string) => void;
  /** Saves the current valid coordinates under `name`. Returns an error text or null. */
  savePlace: (name: string) => string | null;
  removePlace: (id: string) => void;
}

interface ParsedWeather {
  cloud: number | null;
  apparentTempC: number | null;
  windKmh: number | null;
  precipMm: number | null;
  hourly: HourlyWeatherPoint[];
}

function parseCoordinate(text: string): number {
  return Number(text.replace(",", "."));
}

function formatCoordInput(value: number): string {
  return String(+value.toFixed(4));
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function arrayNumber(raw: unknown, index: number): number | null {
  if (!Array.isArray(raw)) return null;
  return finiteOrNull(raw[index]);
}

function parseMeteoTime(raw: string): number {
  // With timezone=UTC Open-Meteo returns local ISO strings without a suffix.
  return Date.parse(/[Zz]|[+-]\d\d:?\d\d$/.test(raw) ? raw : `${raw}Z`);
}

function parseOpenMeteo(payload: unknown): ParsedWeather | null {
  if (typeof payload !== "object" || payload === null) return null;
  const data = payload as {
    current?: Record<string, unknown>;
    hourly?: Record<string, unknown>;
  };
  const current = data.current;
  if (!current) return null;
  const cloud = finiteOrNull(current.cloud_cover);
  if (cloud === null) return null;

  const hourlyRaw = data.hourly;
  const hourly: HourlyWeatherPoint[] = [];
  if (hourlyRaw && Array.isArray(hourlyRaw.time)) {
    const times = hourlyRaw.time;
    for (let i = 0; i < times.length; i++) {
      const rawTime = times[i];
      if (typeof rawTime !== "string") continue;
      const timeMs = parseMeteoTime(rawTime);
      if (!Number.isFinite(timeMs)) continue;
      hourly.push({
        timeMs,
        cloudPct: arrayNumber(hourlyRaw.cloud_cover, i),
        precipMm: arrayNumber(hourlyRaw.precipitation, i),
        precipProbPct: arrayNumber(hourlyRaw.precipitation_probability, i),
        apparentTempC: arrayNumber(hourlyRaw.apparent_temperature, i),
        windKmh: arrayNumber(hourlyRaw.wind_speed_10m, i),
      });
    }
  }
  return {
    cloud,
    apparentTempC: finiteOrNull(current.apparent_temperature),
    windKmh: finiteOrNull(current.wind_speed_10m),
    precipMm: finiteOrNull(current.precipitation),
    hourly,
  };
}

function makePlaceId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    // Fall through to a timestamp id.
  }
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Shared local conditions for the Live tab: location inputs, saved places (local),
 * browser geolocation, current weather and hourly cloud/precipitation/feels-like/wind
 * from Open-Meteo, and local sky geometry. Used by the quick status, "Lokale
 * Sichtbarkeit", the photography windows and the viewing-direction guide.
 */
export function useLocalConditions(oval: OvalWithTime | null): LocalConditionsState {
  // Same default as before: Helsinki area. Replaced by locally saved coordinates on mount.
  const [latText, setLatTextState] = useState("60.17");
  const [lonText, setLonTextState] = useState("24.94");
  const [placesState, setPlacesState] = useState<PlacesState>(createPlacesState);
  const [placesHydrated, setPlacesHydrated] = useState(false);

  const [geoError, setGeoError] = useState<string | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);
  const [cloud, setCloud] = useState<number | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [cloudLoading, setCloudLoading] = useState(true);
  const [apparentTempC, setApparentTempC] = useState<number | null>(null);
  const [windKmh, setWindKmh] = useState<number | null>(null);
  const [precipMm, setPrecipMm] = useState<number | null>(null);
  const [weatherHourly, setWeatherHourly] = useState<HourlyWeatherPoint[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const placesRef = useRef(placesState);
  placesRef.current = placesState;

  const lat = parseCoordinate(latText);
  const lon = parseCoordinate(lonText);
  const valid = isValidCoordinates(lat, lon);

  // Load saved places and the last selected coordinates once on the client.
  useEffect(() => {
    let parsed = createPlacesState();
    try {
      parsed = parsePlacesState(window.localStorage.getItem(PLACES_STORAGE_KEY));
    } catch {
      // localStorage can be blocked; defaults stay active.
    }
    setPlacesState(parsed);
    setLatTextState(formatCoordInput(parsed.lat));
    setLonTextState(formatCoordInput(parsed.lon));
    setPlacesHydrated(true);
  }, []);

  // Persist the saved places and the current valid coordinates locally.
  useEffect(() => {
    if (!placesHydrated || !valid) return;
    try {
      window.localStorage.setItem(
        PLACES_STORAGE_KEY,
        serializePlacesState({
          places: placesState.places,
          activeId: placesState.activeId,
          lat,
          lon,
        }),
      );
    } catch {
      // Ignore storage errors; places still work for this page view.
    }
  }, [placesHydrated, valid, placesState.places, placesState.activeId, lat, lon]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const setLatText = useCallback((value: string) => {
    setLatTextState(value);
    setPlacesState((prev) => (prev.activeId === null ? prev : { ...prev, activeId: null }));
  }, []);
  const setLonText = useCallback((value: string) => {
    setLonTextState(value);
    setPlacesState((prev) => (prev.activeId === null ? prev : { ...prev, activeId: null }));
  }, []);

  const selectPlace = useCallback((id: string) => {
    const current = placesRef.current;
    const place = current.places.find((p) => p.id === id);
    if (!place) return;
    setPlacesState(selectPlacePure(current, id));
    setLatTextState(formatCoordInput(place.lat));
    setLonTextState(formatCoordInput(place.lon));
  }, []);

  const removePlace = useCallback((id: string) => {
    setPlacesState((prev) => removePlacePure(prev, id));
  }, []);

  const savePlace = useCallback(
    (name: string): string | null => {
      if (!valid) return "Bitte gültige Koordinaten eingeben.";
      const current = placesRef.current;
      const result = addPlacePure(current, { id: makePlaceId(), name, lat, lon });
      if (result.error) return result.error;
      setPlacesState(result.state);
      setLatTextState(formatCoordInput(result.state.lat));
      setLonTextState(formatCoordInput(result.state.lon));
      return null;
    },
    [valid, lat, lon],
  );

  useEffect(() => {
    if (!valid) {
      setCloud(null);
      setCloudError(null);
      setCloudLoading(false);
      setApparentTempC(null);
      setWindKmh(null);
      setPrecipMm(null);
      setWeatherHourly([]);
      return;
    }
    const controller = new AbortController();
    setCloud(null);
    setCloudError(null);
    setCloudLoading(true);
    setApparentTempC(null);
    setWindKmh(null);
    setPrecipMm(null);
    setWeatherHourly([]);
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      "&current=cloud_cover,apparent_temperature,wind_speed_10m,precipitation" +
      "&hourly=cloud_cover,precipitation,precipitation_probability,apparent_temperature,wind_speed_10m" +
      "&forecast_days=3&timezone=UTC";
    fetch(url, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<unknown>;
      })
      .then((json) => {
        const parsed = parseOpenMeteo(json);
        if (!parsed || parsed.cloud === null) {
          throw new Error("Keine Bewölkung in der Antwort");
        }
        setCloud(parsed.cloud);
        setApparentTempC(parsed.apparentTempC);
        setWindKmh(parsed.windKmh);
        setPrecipMm(parsed.precipMm);
        setWeatherHourly(parsed.hourly);
        setCloudLoading(false);
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        setCloud(null);
        setApparentTempC(null);
        setWindKmh(null);
        setPrecipMm(null);
        setWeatherHourly([]);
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
        setLatTextState(pos.coords.latitude.toFixed(3));
        setLonTextState(pos.coords.longitude.toFixed(3));
        setPlacesState((prev) => (prev.activeId === null ? prev : { ...prev, activeId: null }));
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

  const ovalPosition = useMemo(
    () =>
      result
        ? classifyOvalPosition({
            lat,
            gmLat: result.gmLat,
            mainBoundary: result.mainBoundary,
            polewardBoundary: result.polewardBoundary,
            diffuseBoundary: result.diffuseBoundary,
          })
        : null,
    [result, lat],
  );

  const ovalReach = useMemo(
    () =>
      result
        ? computeOvalReach({ lat, gmLat: result.gmLat, mlt: result.mlt })
        : null,
    [result, lat],
  );

  const nightWindows = useMemo(
    () => (valid ? computeNightWindows({ lat, lon, nowMs, hourly: weatherHourly }) : null),
    [valid, lat, lon, nowMs, weatherHourly],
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
    apparentTempC,
    windKmh,
    precipMm,
    weatherHourly,
    nowMs,
    result,
    ovalPosition,
    ovalReach,
    nightWindows,
    oval,
    places: placesState.places,
    activePlaceId: placesState.activeId,
    selectPlace,
    savePlace,
    removePlace,
  };
}
