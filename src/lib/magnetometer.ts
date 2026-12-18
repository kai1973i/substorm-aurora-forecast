/**
 * Live ground-magnetometer data for display only.
 *
 * Sources (both public, no key, CORS enabled):
 *   FMI Open Data WFS: https://opendata.fmi.fi/wfs
 *     stored query fmi::observations::magnetometer::simple, 1-minute X values
 *     for Finnish stations. License: CC BY 4.0.
 *   USGS Geomagnetism Web Service: https://geomag.usgs.gov/ws/data/
 *     variation data, 1-minute X values for Alaska stations. Public domain.
 *
 * The data are provisional and are NOT used by the substorm forecast model.
 * Delta-X is the X component minus the median of the first 10 minutes in the
 * displayed 2-hour window. It is a local activity indicator, not an onset detection.
 */

export type MagnetometerNetworkName = "FMI" | "USGS";

export interface MagnetometerStation {
  network: MagnetometerNetworkName;
  code: string;
  name: string;
  latitude: number;
  longitude: number;
  /** UTC timestamps in ms, oldest first. */
  times: number[];
  /** Raw X component in nT (USGS: variation X). */
  x: number[];
  /** X minus the median of the first 10 minutes in the window. */
  deltaX: number[];
  /** Percentage of expected 1-minute samples present in the requested window. */
  coveragePercent: number;
  latest: {
    time: number;
    x: number;
    deltaX: number;
    /** Change of X over the last 10 minutes, if available. */
    change10: number | null;
    change30: number | null;
    change60: number | null;
  } | null;
}

export interface MagnetometerNetwork {
  stations: MagnetometerStation[];
  latestTime: number | null;
  error: string | null;
}

export interface MagnetometerData {
  fetchedAt: string;
  windowStart: string;
  windowEnd: string;
  fmi: MagnetometerNetwork;
  usgs: MagnetometerNetwork;
}

const WINDOW_MINUTES = 120;

const FMI_STATIONS: { code: string; name: string; lat: number; lon: number }[] = [
  { code: "KEV", name: "Kevo", lat: 69.756, lon: 27.007 },
  { code: "MAS", name: "Masi", lat: 69.46, lon: 23.7 },
  { code: "KIL", name: "Kilpisjärvi", lat: 69.058, lon: 20.775 },
  { code: "IVA", name: "Ivalo", lat: 68.559, lon: 27.289 },
  { code: "MUO", name: "Muonio", lat: 68.02, lon: 23.53 },
  { code: "PEL", name: "Pello", lat: 66.904, lon: 24.08 },
  { code: "RAN", name: "Ranua", lat: 65.896, lon: 26.409 },
  { code: "OUJ", name: "Oulujärvi", lat: 64.511, lon: 27.227 },
  { code: "MEK", name: "Mekrijärvi", lat: 62.774, lon: 30.968 },
  { code: "HAN", name: "Hankasalmi", lat: 62.254, lon: 26.596 },
  { code: "NUR", name: "Nurmijärvi", lat: 60.5, lon: 24.65 },
  { code: "TAR", name: "Tartto", lat: 58.26, lon: 26.46 },
];

const USGS_STATIONS = [
  { code: "BRW", name: "Barrow (Utqiaġvik), Alaska", lat: 71.322, lon: -156.622 },
  { code: "DED", name: "Deadhorse, Alaska", lat: 70.355, lon: -148.793 },
  { code: "CMO", name: "College bei Fairbanks, Alaska", lat: 64.874, lon: -147.86 },
];

function isoMinute(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19) + "Z";
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function matchFmiStation(lat: number, lon: number): { code: string; name: string } {
  let best = FMI_STATIONS[0];
  let bestD = Infinity;
  for (const s of FMI_STATIONS) {
    const d = Math.hypot(lat - s.lat, lon - s.lon);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  if (bestD <= 0.2) return { code: best.code, name: best.name };
  return {
    code: `${lat.toFixed(1)}N`,
    name: `${lat.toFixed(2)}°N ${lon.toFixed(2)}°E`,
  };
}

function buildStation(
  network: MagnetometerNetworkName,
  meta: { code: string; name: string; latitude: number; longitude: number },
  timesIn: number[],
  xIn: number[],
  windowStartMs: number,
  windowEndMs: number,
): MagnetometerStation | null {
  const pairs: { t: number; x: number }[] = [];
  for (let i = 0; i < Math.min(timesIn.length, xIn.length); i++) {
    const t = timesIn[i];
    const x = xIn[i];
    if (Number.isFinite(t) && Number.isFinite(x)) pairs.push({ t, x });
  }
  if (pairs.length < 5) return null;
  pairs.sort((a, b) => a.t - b.t);
  // Keep the last value if a timestamp appears twice.
  const dedup: { t: number; x: number }[] = [];
  for (const p of pairs) {
    if (dedup.length > 0 && dedup[dedup.length - 1].t === p.t) dedup[dedup.length - 1] = p;
    else dedup.push(p);
  }
  const times = dedup.map((p) => p.t);
  const x = dedup.map((p) => p.x);
  const expectedSamples = Math.floor((windowEndMs - windowStartMs) / 60_000) + 1;
  const observedSamples = times.filter((t) => t >= windowStartMs && t <= windowEndMs).length;
  const base = median(x.slice(0, Math.min(10, x.length)));
  const deltaX = x.map((v) => +(v - base).toFixed(2));
  const lastT = times[times.length - 1];
  const lastX = x[x.length - 1];
  const changeOver = (minutes: number): number | null => {
    for (let i = times.length - 1; i >= 0; i--) {
      if (times[i] <= lastT - minutes * 60_000) {
        if (lastT - times[i] > (minutes + 5) * 60_000) return null;
        return +(lastX - x[i]).toFixed(2);
      }
    }
    return null;
  };
  return {
    network,
    code: meta.code,
    name: meta.name,
    latitude: meta.latitude,
    longitude: meta.longitude,
    times,
    x,
    deltaX,
    coveragePercent: expectedSamples > 0 ? (observedSamples / expectedSamples) * 100 : 0,
    latest: {
      time: lastT,
      x: +lastX.toFixed(2),
      deltaX: deltaX[deltaX.length - 1],
      change10: changeOver(10),
      change30: changeOver(30),
      change60: changeOver(60),
    },
  };
}

function networkFromStations(
  stations: MagnetometerStation[],
  error: string | null,
): MagnetometerNetwork {
  const latestTime = stations.reduce<number | null>((max, s) => {
    const t = s.latest?.time ?? null;
    return t !== null && (max === null || t > max) ? t : max;
  }, null);
  return { stations, latestTime, error };
}

async function fetchFmi(startMs: number, endMs: number): Promise<MagnetometerNetwork> {
  try {
    const url = new URL("https://opendata.fmi.fi/wfs");
    url.searchParams.set("service", "WFS");
    url.searchParams.set("version", "2.0.0");
    url.searchParams.set("request", "getFeature");
    url.searchParams.set("storedquery_id", "fmi::observations::magnetometer::simple");
    url.searchParams.set("starttime", isoMinute(startMs));
    url.searchParams.set("endtime", isoMinute(endMs));
    url.searchParams.set("timestep", "1");
    url.searchParams.set("bbox", "20,60,30,70");
    url.searchParams.set("parameters", "MAGNX_PT1M_AVG");
    const res = await fetch(url.toString(), {
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const xml = await res.text();
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    const all = Array.from(doc.getElementsByTagName("*"));
    if (all.some((el) => el.localName === "parsererror")) {
      throw new Error("FMI-Antwort ist kein gültiges XML");
    }
    const groups = new Map<
      string,
      { lat: number; lon: number; values: Map<number, number> }
    >();
    for (const el of all) {
      if (el.localName !== "BsWfsElement") continue;
      const children = Array.from(el.getElementsByTagName("*"));
      const text = (localName: string) =>
        children.find((c) => c.localName === localName)?.textContent?.trim() ?? "";
      const param = text("ParameterName");
      if (param !== "MAGNX_PT1M_AVG") continue;
      const t = Date.parse(text("Time"));
      const x = Number(text("ParameterValue"));
      const pos = text("pos").split(/\s+/).map(Number);
      const [lat, lon] = pos;
      if (!Number.isFinite(t) || !Number.isFinite(x) || !Number.isFinite(lat) || !Number.isFinite(lon)) {
        continue;
      }
      const key = `${lat.toFixed(3)},${lon.toFixed(3)}`;
      let g = groups.get(key);
      if (!g) {
        g = { lat, lon, values: new Map<number, number>() };
        groups.set(key, g);
      }
      g.values.set(t, x);
    }
    const stations: (MagnetometerStation & { order: number })[] = [];
    for (const g of groups.values()) {
      const times = Array.from(g.values.keys()).sort((a, b) => a - b);
      const xs = times.map((t) => g.values.get(t)!);
      const meta = matchFmiStation(g.lat, g.lon);
      const built = buildStation(
        "FMI",
        { ...meta, latitude: g.lat, longitude: g.lon },
        times,
        xs,
        startMs,
        endMs,
      );
      if (built) {
        const order = FMI_STATIONS.findIndex((s) => s.code === meta.code);
        stations.push({ ...built, order: order < 0 ? 99 : order });
      }
    }
    stations.sort((a, b) => a.order - b.order);
    if (stations.length === 0) return networkFromStations([], "Keine gültigen FMI-Werte.");
    return networkFromStations(stations, null);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Unbekannter Fehler";
    return networkFromStations([], `FMI nicht erreichbar: ${msg}`);
  }
}

interface UsgsPayload {
  times?: string[];
  values?: { id: string; values: (number | null)[] }[];
  metadata?: { title?: string; error?: string };
}

async function fetchUsgsStation(
  meta: (typeof USGS_STATIONS)[number],
  startMs: number,
  endMs: number,
): Promise<MagnetometerStation> {
  const url = new URL("https://geomag.usgs.gov/ws/data/");
  url.searchParams.set("id", meta.code);
  url.searchParams.set("format", "json");
  url.searchParams.set("sampling_period", "60");
  url.searchParams.set("type", "variation");
  url.searchParams.set("elements", "X");
  url.searchParams.set("starttime", isoMinute(startMs));
  url.searchParams.set("endtime", isoMinute(endMs));
  const res = await fetch(url.toString(), {
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = (await res.json()) as UsgsPayload;
  if (!Array.isArray(json.times) || !Array.isArray(json.values)) {
    const msg = json.metadata?.error ?? json.metadata?.title ?? "Ungültiges Format";
    throw new Error(msg);
  }
  const el = json.values.find((v) => v.id === "X") ?? json.values[0];
  if (!el || !Array.isArray(el.values)) throw new Error("X-Komponente fehlt");
  const times: number[] = [];
  const xs: number[] = [];
  for (let i = 0; i < Math.min(json.times.length, el.values.length); i++) {
    const t = Date.parse(json.times[i]);
    const x = el.values[i];
    if (Number.isFinite(t) && typeof x === "number" && Number.isFinite(x)) {
      times.push(t);
      xs.push(x);
    }
  }
  const built = buildStation(
    "USGS",
    { code: meta.code, name: meta.name, latitude: meta.lat, longitude: meta.lon },
    times,
    xs,
    startMs,
    endMs,
  );
  if (!built) throw new Error("Zu wenige gültige Werte");
  return built;
}

async function fetchUsgs(startMs: number, endMs: number): Promise<MagnetometerNetwork> {
  const results = await Promise.allSettled(
    USGS_STATIONS.map((s) => fetchUsgsStation(s, startMs, endMs)),
  );
  const stations: MagnetometerStation[] = [];
  const failed: string[] = [];
  results.forEach((r, i) => {
    if (r.status === "fulfilled") stations.push(r.value);
    else failed.push(`${USGS_STATIONS[i].code}: ${r.reason instanceof Error ? r.reason.message : "Fehler"}`);
  });
  if (stations.length === 0) {
    return networkFromStations([], `USGS nicht erreichbar: ${failed.join("; ")}`);
  }
  return networkFromStations(stations, failed.length ? `Nicht geladen: ${failed.join("; ")}` : null);
}

export async function fetchMagnetometers(): Promise<MagnetometerData> {
  const endMs = Math.floor(Date.now() / 60_000) * 60_000;
  const startMs = endMs - WINDOW_MINUTES * 60_000;
  const [fmi, usgs] = await Promise.all([
    fetchFmi(startMs, endMs),
    fetchUsgs(startMs, endMs),
  ]);
  return {
    fetchedAt: new Date().toISOString(),
    windowStart: new Date(startMs).toISOString(),
    windowEnd: new Date(endMs).toISOString(),
    fmi,
    usgs,
  };
}

export interface MagnetometerNetworkSummary {
  freshStations: number;
  totalStations: number;
  medianDeltaX: number | null;
  medianChange10: number | null;
  medianChange30: number | null;
  medianChange60: number | null;
}

function medianOrNull(values: number[]): number | null {
  if (values.length === 0) return null;
  return median(values);
}

/** Summarize recent station changes without treating them as onset detections. */
export function summarizeNetwork(
  network: MagnetometerNetwork,
  now = Date.now(),
): MagnetometerNetworkSummary {
  const fresh = network.stations.filter(
    (station) =>
      station.latest !== null &&
      now - station.latest.time <= 10 * 60_000 &&
      now >= station.latest.time,
  );
  return {
    freshStations: fresh.length,
    totalStations: network.stations.length,
    medianDeltaX: medianOrNull(
      fresh.flatMap((station) => station.latest ? [station.latest.deltaX] : []),
    ),
    medianChange10: medianOrNull(
      fresh.flatMap((station) =>
        station.latest?.change10 === null || station.latest?.change10 === undefined
          ? []
          : [station.latest.change10],
      ),
    ),
    medianChange30: medianOrNull(
      fresh.flatMap((station) =>
        station.latest?.change30 === null || station.latest?.change30 === undefined
          ? []
          : [station.latest.change30],
      ),
    ),
    medianChange60: medianOrNull(
      fresh.flatMap((station) =>
        station.latest?.change60 === null || station.latest?.change60 === undefined
          ? []
          : [station.latest.change60],
      ),
    ),
  };
}
