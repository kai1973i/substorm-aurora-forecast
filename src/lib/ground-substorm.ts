/**
 * Ground-based substorm detection with magnetometers at one geomagnetic
 * latitude band (auroral-zone chain).
 *
 * Method (see VALIDATION.md, "Bodenbasierte Substurmerkennung"):
 * - Seven INTERMAGNET observatories at 62.9-68.9 degrees dipole geomagnetic
 *   latitude (pole 80.85 N, 72.76 W), spread over longitudes from Alaska to
 *   Europe (about 63-69 degrees geomagnetic latitude, "one latitude ring").
 * - For each station and minute t, deltaX(t) = X(t) - median(X over
 *   [t-120 min, t-60 min]). The 60-minute lag keeps the onset bay itself out
 *   of the reference.
 * - IL(t) = minimum of deltaX(t) over all stations with valid data (lower
 *   envelope, similar to the IL index of Newell & Gjerloev 2011). At least
 *   3 stations must have valid data.
 * - Ground onsets use the Newell & Gjerloev (2011) onset criteria (the same
 *   rules as for AL in scripts/evaluate-live-log.mts) applied to IL.
 *
 * Data: INTERMAGNET best-avail 1-min X (geographic north, xyzf) through the
 * BGS GIN HAPI service (https://imag-data.bgs.ac.uk/GIN_V1/hapi, CORS *).
 * Data are provisional. The detection is independent of the solar-wind
 * forecast probability and is not an official warning.
 */

export interface RingStation {
  code: string;
  name: string;
  latitude: number;
  longitude: number;
  /** Dipole geomagnetic latitude in degrees (pole 80.85 N, 72.76 W). */
  geomagLatitude: number;
}

export const RING_STATIONS: RingStation[] = [
  { code: "CMO", name: "College, Alaska", latitude: 64.874, longitude: -147.86, geomagLatitude: 65.7 },
  { code: "YKC", name: "Yellowknife, Kanada", latitude: 62.48, longitude: -114.48, geomagLatitude: 68.5 },
  { code: "FCC", name: "Fort Churchill, Kanada", latitude: 58.759, longitude: -94.088, geomagLatitude: 67.1 },
  { code: "NAQ", name: "Narsarsuaq, Grönland", latitude: 61.17, longitude: -45.43, geomagLatitude: 68.9 },
  { code: "ABK", name: "Abisko, Schweden", latitude: 68.358, longitude: 18.823, geomagLatitude: 66.4 },
  { code: "LYC", name: "Lycksele, Schweden", latitude: 64.612, longitude: 18.748, geomagLatitude: 62.9 },
  { code: "SOD", name: "Sodankylä, Finnland", latitude: 67.37, longitude: 26.63, geomagLatitude: 64.3 },
];

export const RING_BASELINE_FROM_MIN = 120;
export const RING_BASELINE_TO_MIN = 60;
export const RING_MIN_BASELINE_VALUES = 30;
export const RING_MIN_STATIONS = 3;
export const RING_WINDOW_MINUTES = 360;
export const RING_DISPLAY_MINUTES = 180;
/** An onset counts as "recent" for this many minutes. */
export const ONSET_RECENT_MINUTES = 90;

const MINUTE_MS = 60_000;
const HAPI = "https://imag-data.bgs.ac.uk/GIN_V1/hapi";

export interface RingStationSeries {
  code: string;
  /** UTC timestamps in ms. */
  times: number[];
  /** X component (geographic north) in nT. */
  x: number[];
}

export interface RingAnalysis {
  startMs: number;
  endMs: number;
  /** Minute grid, oldest first. */
  times: number[];
  /** Lower envelope of deltaX in nT (negative = negative bay), or null. */
  il: (number | null)[];
  /** Station with the lowest deltaX at each minute. */
  lowest: (string | null)[];
  /** Number of stations with valid deltaX at each minute. */
  stationCount: number[];
  /** DeltaX per station code. */
  delta: Record<string, (number | null)[]>;
  /** Ground onset times in ms. */
  onsets: number[];
  /** Stations with valid deltaX in the analysis window. */
  usedStations: string[];
  /** Index of the last minute with a valid IL, or -1. */
  lastValidIndex: number;
}

function median(values: number[]): number {
  values.sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  return values.length % 2 === 0 ? (values[mid - 1] + values[mid]) / 2 : values[mid];
}

/**
 * Newell & Gjerloev (2011) onset criteria on a 1-min series (e.g. AL or IL):
 * decrease by more than 15/30/45 nT in 1/2/3 minutes and a mean decrease of
 * more than 100 nT over the following 26 minutes. At least 21 of the 26
 * minutes must be valid. 30-minute refractory period.
 */
export function detectOnsets(times: number[], values: (number | null)[]): number[] {
  const onsets: number[] = [];
  let last = -Infinity;
  const n = Math.min(times.length, values.length);
  for (let i = 0; i + 30 < n; i++) {
    const a0 = values[i];
    if (a0 === null || !Number.isFinite(a0)) continue;
    const a1 = values[i + 1];
    const a2 = values[i + 2];
    const a3 = values[i + 3];
    if (a1 === null || a2 === null || a3 === null) continue;
    if (!Number.isFinite(a1) || !Number.isFinite(a2) || !Number.isFinite(a3)) continue;
    if (a1 - a0 < -15 && a2 - a0 < -30 && a3 - a0 < -45) {
      let sum = 0;
      let cnt = 0;
      for (let j = i + 4; j <= i + 29; j++) {
        const v = values[j];
        if (v !== null && Number.isFinite(v)) {
          sum += v;
          cnt++;
        }
      }
      if (cnt >= 21 && sum / cnt - a0 < -100) {
        const t = times[i];
        if (t - last >= 30 * MINUTE_MS) {
          onsets.push(t);
          last = t;
        }
      }
    }
  }
  return onsets;
}

/**
 * Analyse the latitude ring on a 1-min grid ending at endMs.
 * minutes is the number of grid minutes (default 6 hours: 2 hours for the
 * baseline lookback plus 3 hours of displayed history plus margin).
 */
export function analyzeRing(
  series: RingStationSeries[],
  endMs: number,
  minutes = RING_WINDOW_MINUTES,
): RingAnalysis {
  const gridEnd = Math.floor(endMs / MINUTE_MS) * MINUTE_MS;
  const startMs = gridEnd - (minutes - 1) * MINUTE_MS;
  const times: number[] = new Array(minutes);
  for (let i = 0; i < minutes; i++) times[i] = startMs + i * MINUTE_MS;

  const delta: Record<string, (number | null)[]> = {};
  const il: (number | null)[] = new Array(minutes).fill(null);
  const lowest: (string | null)[] = new Array(minutes).fill(null);
  const stationCount: number[] = new Array(minutes).fill(0);
  const usedStations: string[] = [];
  const active: { code: string; d: (number | null)[] }[] = [];

  for (const s of series) {
    const raw: (number | null)[] = new Array(minutes).fill(null);
    for (let i = 0; i < s.times.length; i++) {
      const t = s.times[i];
      const x = s.x[i];
      if (!Number.isFinite(t) || !Number.isFinite(x)) continue;
      if (Math.abs(x) >= 90_000) continue;
      const idx = Math.round((t - startMs) / MINUTE_MS);
      if (idx < 0 || idx >= minutes) continue;
      raw[idx] = x;
    }
    const d: (number | null)[] = new Array(minutes).fill(null);
    let any = false;
    for (let i = RING_BASELINE_FROM_MIN; i < minutes; i++) {
      const cur = raw[i];
      if (cur === null) continue;
      const windowVals: number[] = [];
      const from = i - RING_BASELINE_FROM_MIN;
      const to = i - RING_BASELINE_TO_MIN;
      for (let j = from; j <= to; j++) {
        const v = raw[j];
        if (v !== null) windowVals.push(v);
      }
      if (windowVals.length < RING_MIN_BASELINE_VALUES) continue;
      d[i] = +(cur - median(windowVals)).toFixed(2);
      any = true;
    }
    delta[s.code] = d;
    if (any) {
      usedStations.push(s.code);
      active.push({ code: s.code, d });
    }
  }

  for (let i = 0; i < minutes; i++) {
    let min: number | null = null;
    let minCode: string | null = null;
    let count = 0;
    for (const st of active) {
      const v = st.d[i];
      if (v === null) continue;
      count++;
      if (min === null || v < min) {
        min = v;
        minCode = st.code;
      }
    }
    if (count >= RING_MIN_STATIONS && min !== null) {
      il[i] = min;
      lowest[i] = minCode;
      stationCount[i] = count;
    }
  }

  let lastValidIndex = -1;
  for (let i = minutes - 1; i >= 0; i--) {
    if (il[i] !== null) {
      lastValidIndex = i;
      break;
    }
  }

  return {
    startMs,
    endMs: gridEnd,
    times,
    il,
    lowest,
    stationCount,
    delta,
    onsets: detectOnsets(times, il),
    usedStations,
    lastValidIndex,
  };
}

export interface RingState {
  /** Latest IL value in the window, or null. */
  indexNow: number | null;
  indexTime: number | null;
  lowestStation: string | null;
  /** Age of the latest value in minutes relative to nowMs. */
  ageMinutes: number | null;
  /** Onsets in the display window (last RING_DISPLAY_MINUTES). */
  recentOnsets: number[];
  /** Last onset at any time in the analysis window. */
  lastOnset: number | null;
  /** True if an onset lies within ONSET_RECENT_MINUTES before the latest data. */
  active: boolean;
}

export function ringState(analysis: RingAnalysis, nowMs: number): RingState {
  const i = analysis.lastValidIndex;
  const indexNow = i >= 0 ? analysis.il[i] : null;
  const indexTime = i >= 0 ? analysis.times[i] : null;
  const recentFrom = nowMs - RING_DISPLAY_MINUTES * MINUTE_MS;
  const recentOnsets = analysis.onsets.filter((t) => t >= recentFrom && t <= nowMs);
  const lastOnset = analysis.onsets.length ? analysis.onsets[analysis.onsets.length - 1] : null;
  const refTime = indexTime ?? nowMs;
  const active = lastOnset !== null && refTime - lastOnset <= ONSET_RECENT_MINUTES * MINUTE_MS;
  return {
    indexNow,
    indexTime,
    lowestStation: i >= 0 ? analysis.lowest[i] : null,
    ageMinutes: indexTime !== null ? (nowMs - indexTime) / MINUTE_MS : null,
    recentOnsets,
    lastOnset,
    active,
  };
}

function isoMinute(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19) + "Z";
}

async function fetchRingStation(meta: RingStation, nowMs: number): Promise<RingStationSeries> {
  const id = `${meta.code.toLowerCase()}/best-avail/PT1M/xyzf`;
  const infoRes = await fetch(`${HAPI}/info?id=${id}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!infoRes.ok) throw new Error(`HTTP ${infoRes.status} (Info)`);
  const info = (await infoRes.json()) as { stopDate?: string };
  const stopMs = info.stopDate ? Date.parse(info.stopDate) : NaN;
  if (!Number.isFinite(stopMs)) throw new Error("Kein Datenende gemeldet");
  const endMs = Math.min(Math.floor(nowMs / MINUTE_MS) * MINUTE_MS, Math.floor(stopMs / MINUTE_MS) * MINUTE_MS);
  const startMs = endMs - (RING_WINDOW_MINUTES - 1) * MINUTE_MS;
  const url =
    `${HAPI}/data?id=${id}` +
    `&time.min=${isoMinute(startMs)}&time.max=${isoMinute(endMs)}`;
  const res = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  const times: number[] = [];
  const x: number[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!/^\d{4}-/.test(line)) continue;
    const p = line.split(",");
    const t = Date.parse(p[0]);
    const v = Number(p[1]);
    if (Number.isFinite(t) && Number.isFinite(v) && Math.abs(v) < 90_000) {
      times.push(t);
      x.push(v);
    }
  }
  if (times.length < 30) throw new Error("Zu wenige gültige Werte");
  return { code: meta.code, times, x };
}

export interface GroundRingData {
  fetchedAt: string;
  series: RingStationSeries[];
  failed: { code: string; message: string }[];
}

/** Fetch the last RING_WINDOW_MINUTES (1-min X) for all ring stations. */
export async function fetchGroundRing(nowMs = Date.now()): Promise<GroundRingData> {
  const results = await Promise.allSettled(
    RING_STATIONS.map((s) => fetchRingStation(s, nowMs)),
  );
  const series: RingStationSeries[] = [];
  const failed: { code: string; message: string }[] = [];
  results.forEach((r, i) => {
    if (r.status === "fulfilled") {
      series.push(r.value);
    } else {
      failed.push({
        code: RING_STATIONS[i].code,
        message: r.reason instanceof Error ? r.reason.message : "Fehler",
      });
    }
  });
  return { fetchedAt: new Date().toISOString(), series, failed };
}
