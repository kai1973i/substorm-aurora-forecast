/**
 * Clear, astronomically dark photography windows for one location.
 *
 * Pure functions only. Inputs are hourly Open-Meteo values (UTC) plus the local
 * astronomical calculation. Rules (explicit, no interpolation):
 *   - astronomical dark: Sun below -18° (astronomical twilight ended);
 *   - clear enough: cloud cover <= 50 %;
 *   - dry enough: precipitation <= 0.1 mm/h and precipitation probability <= 50 %;
 *   - missing values are never treated as clear or dry.
 * A window is a run of consecutive usable hourly slots. Hours with missing data or
 * missing hourly rows break a window. Moon illumination and height are reported per
 * window but do not exclude a window.
 */
import {
  ASTRONOMICAL_DARK_SUN_ALT_DEG,
  isValidCoordinates,
  moonInfo,
  solarAltitudeDeg,
  type MoonInfo,
} from "./local-sky.ts";

export const NIGHT_WINDOW_CLOUD_MAX_PCT = 50;
export const NIGHT_WINDOW_PRECIP_MAX_MM = 0.1;
export const NIGHT_WINDOW_PRECIP_PROB_MAX_PCT = 50;
export const NIGHT_WINDOW_HORIZON_HOURS = 48;
export const NIGHT_WINDOW_MAX_COUNT = 3;
const TWILIGHT_SAMPLE_MS = 5 * 60_000;
const HOUR_MS = 3_600_000;

export interface HourlyWeatherPoint {
  timeMs: number;
  cloudPct: number | null;
  precipMm: number | null;
  precipProbPct: number | null;
  apparentTempC: number | null;
  windKmh: number | null;
}

export interface NightWindow {
  /** Start of the usable window (current time if the window is already running). */
  startMs: number;
  endMs: number;
  hours: number;
  /** True if the window already started before or at nowMs. */
  startsNow: boolean;
  minCloudPct: number;
  maxCloudPct: number;
  meanCloudPct: number;
  maxPrecipMm: number | null;
  maxPrecipProbPct: number | null;
  minApparentTempC: number | null;
  maxApparentTempC: number | null;
  maxWindKmh: number | null;
  moonAltMidDeg: number | null;
  moonIllumination: number | null;
  moonStirs: boolean;
}

export type TwilightState = "normal" | "always_dark" | "never_dark";

export interface TwilightSummary {
  sunAltNowDeg: number;
  darkNow: boolean;
  state: TwilightState;
  nextDuskMs: number | null;
  nextDawnMs: number | null;
}

export interface NightWindowsResult {
  windows: NightWindow[];
  totalWindows: number;
  twilight: TwilightSummary;
  moon: MoonInfo;
  hasHourlyData: boolean;
  /** Counts of hours in the next 48 h that are astronomically dark. */
  darkHours: number;
  clearDarkHours: number;
  cloudyDarkHours: number;
  rainDarkHours: number;
  missingDarkHours: number;
}

export interface NightWindowsInput {
  lat: number;
  lon: number;
  nowMs: number;
  hourly: HourlyWeatherPoint[];
}

export type NextClearGapState = "now" | "upcoming" | "none" | "never_dark" | "no_data";

export interface NextClearGap {
  state: NextClearGapState;
  window: NightWindow | null;
}

/** First (possibly running) clear, astronomically dark window for compact summaries. */
export function firstClearDarkGap(result: NightWindowsResult | null): NextClearGap {
  if (!result || !result.hasHourlyData) return { state: "no_data", window: null };
  const first = result.windows[0] ?? null;
  if (first) {
    return { state: first.startsNow ? "now" : "upcoming", window: first };
  }
  if (result.twilight.state === "never_dark") return { state: "never_dark", window: null };
  return { state: "none", window: null };
}

export function formatUtcClock(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

function utcDayStart(ms: number): number {
  return Math.floor(ms / 86_400_000) * 86_400_000;
}

export function formatNightDayLabel(ms: number, nowMs: number): string {
  const diffDays = Math.round((utcDayStart(ms) - utcDayStart(nowMs)) / 86_400_000);
  if (diffDays === 0) return "Heute";
  if (diffDays === 1) return "Morgen";
  const d = new Date(ms);
  return `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.`;
}

export function formatNightMoment(ms: number, nowMs: number): string {
  return `${formatNightDayLabel(ms, nowMs)} ${formatUtcClock(ms)} UTC`;
}

export function formatNightWindowRange(window: NightWindow, nowMs: number): string {
  const startLabel = formatNightDayLabel(window.startMs, nowMs);
  const endLabel = formatNightDayLabel(window.endMs - 60_000, nowMs);
  if (window.startsNow) {
    return endLabel === startLabel
      ? `Jetzt bis ${formatUtcClock(window.endMs)} UTC`
      : `Jetzt bis ${endLabel} ${formatUtcClock(window.endMs)} UTC`;
  }
  if (startLabel === endLabel) {
    return `${startLabel} ${formatUtcClock(window.startMs)}–${formatUtcClock(window.endMs)} UTC`;
  }
  return `${startLabel} ${formatUtcClock(window.startMs)} – ${endLabel} ${formatUtcClock(window.endMs)} UTC`;
}

export function formatWindowHours(hours: number): string {
  const rounded = Math.round(hours * 10) / 10;
  const digits = Number.isInteger(rounded) ? 0 : 1;
  return `${rounded.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })} h`;
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function cleanCloud(value: unknown): number | null {
  return finite(value) ? Math.max(0, Math.min(100, value)) : null;
}

function cleanPrecip(value: unknown): number | null {
  return finite(value) && value >= 0 ? value : null;
}

function cleanProb(value: unknown): number | null {
  return finite(value) ? Math.max(0, Math.min(100, value)) : null;
}

function cleanNumber(value: unknown): number | null {
  return finite(value) ? value : null;
}

function normalizeHourly(hourly: HourlyWeatherPoint[]): HourlyWeatherPoint[] {
  if (!Array.isArray(hourly)) return [];
  const byTime = new Map<number, HourlyWeatherPoint>();
  for (const point of hourly) {
    if (!point || !finite(point.timeMs)) continue;
    byTime.set(point.timeMs, {
      timeMs: point.timeMs,
      cloudPct: cleanCloud(point.cloudPct),
      precipMm: cleanPrecip(point.precipMm),
      precipProbPct: cleanProb(point.precipProbPct),
      apparentTempC: cleanNumber(point.apparentTempC),
      windKmh: cleanPrecip(point.windKmh),
    });
  }
  return Array.from(byTime.values()).sort((a, b) => a.timeMs - b.timeMs);
}

function computeTwilight(lat: number, lon: number, nowMs: number, horizonEndMs: number): TwilightSummary {
  const sunAltNowDeg = solarAltitudeDeg(lat, lon, nowMs);
  const darkNow = sunAltNowDeg < ASTRONOMICAL_DARK_SUN_ALT_DEG;
  let prevDark = darkNow;
  let nextDuskMs: number | null = null;
  let nextDawnMs: number | null = null;
  let transitions = 0;
  for (let t = nowMs + TWILIGHT_SAMPLE_MS; t <= horizonEndMs; t += TWILIGHT_SAMPLE_MS) {
    const dark = solarAltitudeDeg(lat, lon, t) < ASTRONOMICAL_DARK_SUN_ALT_DEG;
    if (dark !== prevDark) {
      transitions++;
      if (dark && nextDuskMs === null) nextDuskMs = t;
      if (!dark && nextDawnMs === null) nextDawnMs = t;
    }
    prevDark = dark;
  }
  const state: TwilightState =
    transitions === 0 ? (darkNow ? "always_dark" : "never_dark") : "normal";
  return { sunAltNowDeg, darkNow, state, nextDuskMs, nextDawnMs };
}

/**
 * Compute the next clear, astronomically dark windows from hourly weather data.
 * Returns null for invalid coordinates or an invalid evaluation time.
 */
export function computeNightWindows(input: NightWindowsInput): NightWindowsResult | null {
  const { lat, lon, nowMs } = input;
  if (!isValidCoordinates(lat, lon) || !finite(nowMs)) return null;
  const horizonEndMs = nowMs + NIGHT_WINDOW_HORIZON_HOURS * HOUR_MS;
  const points = normalizeHourly(input.hourly);
  const twilight = computeTwilight(lat, lon, nowMs, horizonEndMs);
  const moon = moonInfo(lat, lon, nowMs);
  if (!moon) return null;

  const slots = points.filter((p) => p.timeMs + HOUR_MS > nowMs && p.timeMs < horizonEndMs);

  let darkHours = 0;
  let clearDarkHours = 0;
  let cloudyDarkHours = 0;
  let rainDarkHours = 0;
  let missingDarkHours = 0;

  const rawWindows: Array<{
    slots: HourlyWeatherPoint[];
    startMs: number;
    endMs: number;
    startsNow: boolean;
  }> = [];
  let currentSlots: HourlyWeatherPoint[] = [];
  let lastGoodTime: number | null = null;

  const flush = () => {
    if (currentSlots.length === 0) return;
    const first = currentSlots[0].timeMs;
    const last = currentSlots[currentSlots.length - 1].timeMs;
    const endMs = last + HOUR_MS;
    const startsNow = first <= nowMs;
    const startMs = startsNow ? Math.min(nowMs, endMs) : first;
    rawWindows.push({ slots: currentSlots.slice(), startMs, endMs, startsNow });
    currentSlots = [];
  };

  for (const slot of slots) {
    const evalTime = Math.max(slot.timeMs + HOUR_MS / 2, nowMs);
    const dark = solarAltitudeDeg(lat, lon, evalTime) < ASTRONOMICAL_DARK_SUN_ALT_DEG;
    if (!dark) {
      flush();
      lastGoodTime = null;
      continue;
    }
    darkHours++;
    const cloudKnown = slot.cloudPct !== null;
    const dryKnown = slot.precipMm !== null || slot.precipProbPct !== null;
    const cloudBlocked = slot.cloudPct !== null && slot.cloudPct > NIGHT_WINDOW_CLOUD_MAX_PCT;
    const rainBlocked =
      (slot.precipMm !== null && slot.precipMm > NIGHT_WINDOW_PRECIP_MAX_MM) ||
      (slot.precipProbPct !== null && slot.precipProbPct > NIGHT_WINDOW_PRECIP_PROB_MAX_PCT);
    const good = cloudKnown && !cloudBlocked && dryKnown && !rainBlocked;

    if (good) {
      clearDarkHours++;
      if (lastGoodTime !== null && slot.timeMs === lastGoodTime + HOUR_MS) {
        currentSlots.push(slot);
      } else {
        flush();
        currentSlots = [slot];
      }
      lastGoodTime = slot.timeMs;
    } else {
      flush();
      lastGoodTime = null;
      if (cloudBlocked) cloudyDarkHours++;
      else if (rainBlocked) rainDarkHours++;
      else missingDarkHours++;
    }
  }
  flush();

  const windows: NightWindow[] = rawWindows
    .map((raw) => {
      const s = raw.slots;
      const clouds = s.map((x) => x.cloudPct as number);
      const precMs = s.map((x) => x.precipMm).filter((x): x is number => x !== null);
      const probs = s.map((x) => x.precipProbPct).filter((x): x is number => x !== null);
      const temps = s.map((x) => x.apparentTempC).filter((x): x is number => x !== null);
      const winds = s.map((x) => x.windKmh).filter((x): x is number => x !== null);
      const midMs = raw.startMs + (raw.endMs - raw.startMs) / 2;
      const moonMid = moonInfo(lat, lon, midMs);
      const moonAlt = moonMid ? +moonMid.altitudeDeg.toFixed(0) : null;
      const moonIll = moonMid ? moonMid.illumination : null;
      return {
        startMs: raw.startMs,
        endMs: raw.endMs,
        hours: +((raw.endMs - raw.startMs) / HOUR_MS).toFixed(2),
        startsNow: raw.startsNow,
        minCloudPct: Math.min(...clouds),
        maxCloudPct: Math.max(...clouds),
        meanCloudPct: Math.round(clouds.reduce((a, b) => a + b, 0) / clouds.length),
        maxPrecipMm: precMs.length ? Math.max(...precMs) : null,
        maxPrecipProbPct: probs.length ? Math.max(...probs) : null,
        minApparentTempC: temps.length ? Math.min(...temps) : null,
        maxApparentTempC: temps.length ? Math.max(...temps) : null,
        maxWindKmh: winds.length ? Math.max(...winds) : null,
        moonAltMidDeg: moonAlt,
        moonIllumination: moonIll,
        moonStirs: moonAlt !== null && moonIll !== null && moonAlt > 0 && moonIll >= 0.5,
      };
    })
    .filter((w) => w.endMs > w.startMs);

  return {
    windows: windows.slice(0, NIGHT_WINDOW_MAX_COUNT),
    totalWindows: windows.length,
    twilight,
    moon,
    hasHourlyData: slots.length > 0,
    darkHours,
    clearDarkHours,
    cloudyDarkHours,
    rainDarkHours,
    missingDarkHours,
  };
}
