/**
 * Live forecast pipeline: NOAA SWPC real-time solar wind (DSCOVR/ACE at L1)
 * -> 5-min series -> WINDMI nowcast + probabilistic onset probability.
 *
 * Data sources (public, no key):
 *   https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json
 *   https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json
 *
 * Times from SWPC are UTC at the spacecraft (L1). Solar wind needs about
 * 30-60 min to reach the magnetopause; delayMinutes gives the current estimate.
 */
import { simulateWindmi, detectOnsets5Min, RE, type SolarWindSample } from "./windmi.ts";
import {
  predictOnsetProbability,
  newellRate,
  MIN_SERIES_LENGTH,
  type FiveMinutePoint,
  type ProbabilityResult,
} from "./probabilistic.ts";
import { PROB_MODEL } from "./probabilistic.ts";
import { predictAuroralOval, type AuroralOval } from "./auroral-oval.ts";

const MAG_URL = "https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json";
const WIND_URL = "https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json";

interface SwpcMagRow {
  time_tag: string;
  active?: boolean;
  by_gsm?: number | null;
  bz_gsm?: number | null;
  bt?: number | null;
}
interface SwpcWindRow {
  time_tag: string;
  active?: boolean;
  proton_speed?: number | null;
  proton_density?: number | null;
  proton_vx_gse?: number | null;
}

export interface LiveForecast {
  fetchedAt: string;
  source: {
    name: string;
    magLatest: string;
    windLatest: string;
    mergedLatest: string;
  };
  quality: {
    magAgeMinutes: number;
    plasmaAgeMinutes: number;
    mergedAgeMinutes: number;
    expectedBins: number;
    receivedBins: number;
    imputedBins: number;
    usableBins: number;
    unfilledBins: number;
    completeness: number;
    contiguousFeatureWindow: boolean;
  };
  current: {
    time: string;
    by: number;
    bz: number;
    bt: number;
    v: number;
    n: number;
  } | null;
  delayMinutes: number | null;
  coupling: { newellNow: number; newellMean30: number } | null;
  probability: ProbabilityResult | null;
  probabilityError: string | null;
  windmi: {
    alNow: number;
    alMin: number;
    alMax: number;
    times: string[];
    al: number[];
    bz: number[];
    v: number[];
    vswKv: number[];
    onsets: { time: string; minutesAgo: number; alAtOnset: number }[];
  } | null;
  /** Feldstein-Starkov oval from the current WINDMI model AL, shifted to Earth time. */
  oval: (AuroralOval & { earthTime: string }) | null;
  seriesLength: number;
  warnings: string[];
}

let cache: { at: number; data: LiveForecast } | null = null;
const TTL_MS = 45_000;

async function fetchJson<T>(url: string, timeoutMs = 12_000): Promise<T> {
  const res = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} für ${url}`);
  return (await res.json()) as T;
}

function parseTime(s: string): number {
  // SWPC timestamps have no timezone suffix but are UTC.
  return Date.parse(/[Zz]|[+-]\d\d:?\d\d$/.test(s) ? s : s + "Z");
}

const finite = (x: unknown): x is number =>
  typeof x === "number" && Number.isFinite(x);

function resample5Min(
  rows: { t: number; by: number; bz: number; v: number; n: number }[],
): FiveMinutePoint[] {
  const step = 5 * 60 * 1000;
  const bins = new Map<
    number,
    { by: number[]; bz: number[]; v: number[]; n: number[] }
  >();
  for (const r of rows) {
    const t = Math.floor(r.t / step) * step;
    let b = bins.get(t);
    if (!b) {
      b = { by: [], bz: [], v: [], n: [] };
      bins.set(t, b);
    }
    if (finite(r.by)) b.by.push(r.by);
    if (finite(r.bz)) b.bz.push(r.bz);
    if (finite(r.v)) b.v.push(r.v);
    if (finite(r.n)) b.n.push(r.n);
  }
  const avg = (a: number[]) =>
    a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN;
  const out: FiveMinutePoint[] = [];
  for (const t of Array.from(bins.keys()).sort((a, b) => a - b)) {
    const b = bins.get(t)!;
    out.push({ t, by: avg(b.by), bz: avg(b.bz), v: avg(b.v), n: avg(b.n) });
  }
  return out;
}

export function fillShortGaps(points: FiveMinutePoint[]): {
  points: FiveMinutePoint[];
  imputedBins: number;
} {
  const out: FiveMinutePoint[] = [];
  let last: FiveMinutePoint | null = null;
  let imputedBins = 0;
  const step = 5 * 60 * 1000;
  for (const p of points) {
    const ok = Number.isFinite(p.by) && Number.isFinite(p.bz) && Number.isFinite(p.v) && Number.isFinite(p.n);
    if (!ok) continue;
    if (last) {
      const gap = Math.max(0, Math.round((p.t - last.t) / step) - 1);
      if (gap > 0 && gap <= 6) {
        for (let i = 1; i <= gap; i++) {
          out.push({ ...last, t: last.t + i * step });
          imputedBins++;
        }
      }
    }
    out.push({ ...p });
    last = p;
  }
  return { points: out, imputedBins };
}

export function hasRegularFeatureWindow(
  points: FiveMinutePoint[],
  length = MIN_SERIES_LENGTH,
): boolean {
  const tail = points.slice(-length);
  return (
    tail.length === length &&
    tail.every(
      (point, index) =>
        index === 0 || point.t - tail[index - 1].t === 5 * 60 * 1000,
    )
  );
}

export async function getLiveForecast(force = false): Promise<LiveForecast> {
  if (!force && cache && Date.now() - cache.at < TTL_MS) return cache.data;

  const [mag, wind] = await Promise.all([
    fetchJson<SwpcMagRow[]>(MAG_URL),
    fetchJson<SwpcWindRow[]>(WIND_URL),
  ]);
  const warnings: string[] = [];
  if (!Array.isArray(mag) || mag.length === 0) throw new Error("Keine Magnetfelddaten von NOAA SWPC");
  if (!Array.isArray(wind) || wind.length === 0) throw new Error("Keine Plasmadaten von NOAA SWPC");

  const magLatest = mag.reduce<number | null>((latest, row) => {
    const t = row.time_tag ? parseTime(row.time_tag) : NaN;
    return Number.isFinite(t) && finite(row.by_gsm) && finite(row.bz_gsm)
      ? Math.max(latest ?? -Infinity, t)
      : latest;
  }, null);
  const windLatest = wind.reduce<number | null>((latest, row) => {
    const t = row.time_tag ? parseTime(row.time_tag) : NaN;
    const speed = finite(row.proton_speed) ? row.proton_speed : row.proton_vx_gse;
    return Number.isFinite(t) && finite(speed) && finite(row.proton_density)
      ? Math.max(latest ?? -Infinity, t)
      : latest;
  }, null);
  if (magLatest === null) throw new Error("Keine gültigen Magnetfelddaten von NOAA SWPC");
  if (windLatest === null) throw new Error("Keine gültigen Plasmadaten von NOAA SWPC");

  const windByMinute = new Map<number, SwpcWindRow>();
  for (const r of wind) {
    if (r.time_tag) windByMinute.set(Math.floor(parseTime(r.time_tag) / 60000), r);
  }
  const merged: { t: number; by: number; bz: number; v: number; n: number }[] = [];
  for (const r of mag) {
    if (!r.time_tag) continue;
    const t = parseTime(r.time_tag);
    if (!Number.isFinite(t)) continue;
    const key = Math.floor(t / 60000);
    const w =
      windByMinute.get(key) ?? windByMinute.get(key - 1) ?? windByMinute.get(key + 1);
    const by = r.by_gsm;
    const bz = r.bz_gsm;
    const v = w ? (finite(w.proton_speed) ? w.proton_speed : Math.abs(w.proton_vx_gse ?? NaN)) : NaN;
    const n = w?.proton_density ?? NaN;
    if (!finite(by) || !finite(bz) || !finite(v) || !finite(n)) continue;
    merged.push({ t, by, bz, v, n });
  }
  merged.sort((a, b) => a.t - b.t);
  if (merged.length === 0) throw new Error("Keine vollständigen Solarwind-Datensätze (B, v, n) verfügbar");

  const latest = merged[merged.length - 1];
  const cutoff = latest.t - 7 * 3600 * 1000;
  const recent = merged.filter((r) => r.t >= cutoff);
  const rawBins = resample5Min(recent);
  const filled = fillShortGaps(rawBins);
  const bins = filled.points;
  const latestBin = bins[bins.length - 1];
  const now = Date.now();
  const periodStart = Math.floor(cutoff / (5 * 60 * 1000)) * (5 * 60 * 1000);
  const expectedBins = latestBin
    ? Math.floor((latestBin.t - periodStart) / (5 * 60 * 1000)) + 1
    : 0;
  const quality = {
    magAgeMinutes: +Math.max(0, (now - magLatest) / 60_000).toFixed(1),
    plasmaAgeMinutes: +Math.max(0, (now - windLatest) / 60_000).toFixed(1),
    mergedAgeMinutes: +Math.max(0, (now - latest.t) / 60_000).toFixed(1),
    expectedBins,
    receivedBins: rawBins.length,
    imputedBins: filled.imputedBins,
    usableBins: bins.length,
    unfilledBins: Math.max(0, expectedBins - bins.length),
    completeness: expectedBins ? rawBins.length / expectedBins : 0,
    contiguousFeatureWindow: hasRegularFeatureWindow(bins),
  };

  const delaySeconds = (1.5e9 - 10 * RE) / (Math.max(latest.v, 50) * 1000);
  const delayMinutes = +(delaySeconds / 60).toFixed(0);

  const current = latestBin
    ? {
        time: new Date(latestBin.t).toISOString(),
        by: +latestBin.by.toFixed(2),
        bz: +latestBin.bz.toFixed(2),
        bt: +Math.hypot(latestBin.by, latestBin.bz).toFixed(2),
        v: +latestBin.v.toFixed(1),
        n: +latestBin.n.toFixed(2),
      }
    : null;

  let probability: ProbabilityResult | null = null;
  let probabilityError: string | null = null;
  if (quality.contiguousFeatureWindow) {
    probability = predictOnsetProbability(bins, PROB_MODEL);
    if (!probability) {
      probabilityError = "Merkmale konnten aus den verfügbaren Daten nicht berechnet werden.";
    }
  } else if (bins.length >= 49) {
    probabilityError =
      "Im letzten 4-Stunden-Fenster gibt es eine längere Datenlücke; das Wahrscheinlichkeitsmodell wird nicht berechnet.";
  } else {
    probabilityError = `Zu wenige Daten für das Wahrscheinlichkeitsmodell (${bins.length} von mindestens 49 5-Minuten-Werten).`;
  }

  let coupling: LiveForecast["coupling"] = null;
  if (latestBin) {
    const last = newellRate(latestBin.by, latestBin.bz, latestBin.v);
    const tail = bins.slice(-6);
    const mean30 = tail.reduce((s, p) => s + newellRate(p.by, p.bz, p.v), 0) / tail.length;
    coupling = { newellNow: +last.toFixed(0), newellMean30: +mean30.toFixed(0) };
  }

  let windmi: LiveForecast["windmi"] = null;
  if (bins.length >= 12) {
    const samples: SolarWindSample[] = bins.map((p) => ({
      t: p.t,
      by: p.by,
      bz: p.bz,
      v: p.v,
    }));
    const sim = simulateWindmi(samples, { dtSeconds: 5, lambdaAL: 3275 });
    const onsets = detectOnsets5Min(sim.alModel, sim.times);
    windmi = {
      alNow: +sim.alModel[sim.alModel.length - 1].toFixed(1),
      alMin: +Math.min(...sim.alModel).toFixed(1),
      alMax: +Math.max(...sim.alModel).toFixed(1),
      times: sim.times.map((t) => new Date(t).toISOString()),
      al: sim.alModel.map((x) => +x.toFixed(1)),
      bz: bins.map((p) => +p.bz.toFixed(2)),
      v: bins.map((p) => +p.v.toFixed(1)),
      vswKv: sim.vsw.map((x) => +(x / 1000).toFixed(2)),
      onsets: onsets.map((o) => ({
        time: new Date(o.time).toISOString(),
        minutesAgo: +( (latest.t - o.time) / 60000 ).toFixed(0),
        alAtOnset: +o.alAtOnset.toFixed(1),
      })),
    };
  } else {
    warnings.push("Zu wenige Solarwind-Daten für den WINDMI-Lauf.");
  }

  let oval: LiveForecast["oval"] = null;
  if (windmi) {
    const ovalRaw = predictAuroralOval(windmi.alNow);
    if (ovalRaw) {
      const earthMs = (latestBin ? latestBin.t : latest.t) + delayMinutes * 60_000;
      oval = { ...ovalRaw, earthTime: new Date(earthMs).toISOString() };
    }
  }

  if (bins.length < 49) {
    warnings.push("Datenlücke: nicht genug 5-Minuten-Werte für alle Merkmale.");
  }
  if (
    quality.magAgeMinutes > 10 ||
    quality.plasmaAgeMinutes > 10 ||
    quality.mergedAgeMinutes > 10
  ) {
    warnings.push("Mindestens eine NOAA-SWPC-Quelle ist älter als 10 Minuten.");
  }
  if (quality.completeness < 0.9) {
    warnings.push("Weniger als 90 % der erwarteten 5-Minuten-Werte sind verfügbar.");
  }
  if (quality.unfilledBins > 0) {
    warnings.push("Längere Datenlücken werden nicht aufgefüllt; WINDMI kann sie nicht als Messwerte behandeln.");
  }
  if (!quality.contiguousFeatureWindow && bins.length >= 49) {
    warnings.push("Längere Datenlücke im Merkmalsfenster; die Wahrscheinlichkeitsprognose ist pausiert.");
  }
  if (latest.v > 900 || latest.v < 150) {
    warnings.push("Ungewöhnliche Solarwind-Geschwindigkeit; Datenquelle prüfen.");
  }

  const data: LiveForecast = {
    fetchedAt: new Date().toISOString(),
    source: {
      name: "NOAA SWPC Real-Time Solar Wind (DSCOVR/ACE, L1)",
      magLatest: new Date(magLatest).toISOString(),
      windLatest: new Date(windLatest).toISOString(),
      mergedLatest: new Date(latest.t).toISOString(),
    },
    quality,
    current,
    delayMinutes,
    coupling,
    probability,
    probabilityError,
    windmi,
    oval,
    seriesLength: bins.length,
    warnings,
  };
  cache = { at: Date.now(), data };
  return data;
}
