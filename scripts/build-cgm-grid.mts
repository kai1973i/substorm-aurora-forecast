/**
 * Build the compact runtime table for corrected geomagnetic (CGM) latitude.
 *
 * Source: NASA OMNIWeb "Corrected Geomagnetic Coordinates" service
 * (https://omniweb.gsfc.nasa.gov/vitmo/cgm.html, GEO -> CGM, IGRF-14,
 * epoch 2025, altitude 110 km). For each 5-degree geographic longitude the
 * service computes one latitude profile in the northern (20..90 deg) and
 * southern (-90..-20 deg) hemisphere. The values are stored as integers in
 * units of 0.01 degree; the runtime interpolates bilinearly (src/lib/cgm.ts).
 *
 * The service accepts geographic (geocentric) latitude and longitudes 0..360.
 * Longitudes are degrees east (0..355 in 5-degree steps). CGM latitude in the
 * near-equator band |lat| < 20 deg is not defined by NASA OMNIWeb; the app
 * falls back to the dipole approximation there.
 *
 * Run:  npm run cgm:build
 * Out:  src/lib/cgm-grid.ts
 * Cache: /tmp/cgm-grid-cache-<year>.json (resumes interrupted runs)
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const OUT = join(SCRIPT_DIR, "..", "src", "lib", "cgm-grid.ts");
const LEGACY_JSON = join(SCRIPT_DIR, "..", "src", "lib", "cgm-grid.json");
const ENDPOINT = "https://omniweb.gsfc.nasa.gov/cgi/vitmo/cgm_model.cgi";

const EPOCH_YEAR = 2025;
const ALTITUDE_KM = 110;
const LONGITUDE_START_DEG = 0;
const LONGITUDE_STEP_DEG = 5;
const LONGITUDE_COUNT = 72;
const LATITUDE_STEP_DEG = 2.5;
const NORTH_START_DEG = 20;
const NORTH_STOP_DEG = 90;
const SOUTH_START_DEG = -90;
const SOUTH_STOP_DEG = -20;
const NORTH_COUNT = Math.round((NORTH_STOP_DEG - NORTH_START_DEG) / LATITUDE_STEP_DEG) + 1;
const SOUTH_COUNT = Math.round((SOUTH_STOP_DEG - SOUTH_START_DEG) / LATITUDE_STEP_DEG) + 1;
const CONCURRENCY = 2;
const CACHE = `/tmp/cgm-grid-cache-${EPOCH_YEAR}.json`;

const clean = (x: number) => Math.round(x * 100) / 100;
const round2 = (x: number) => Math.round(x * 100);

async function fetchProfile(startLat: number, stopLat: number, lon: number, count: number): Promise<number[]> {
  const body = new URLSearchParams({
    model: "cgm",
    year: String(EPOCH_YEAR),
    height: String(ALTITUDE_KM),
    geo_flag: "1",
    latitude: String(startLat),
    longitude: String(lon),
    profile: "2",
    start: String(startLat),
    stop: String(stopLat),
    step: String(LATITUDE_STEP_DEG),
    format: "0",
    vars: "04",
  });
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Connection: "close" },
        body: body.toString(),
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = await res.text();
      const pre = html.match(/<pre>([\s\S]*?)<\/pre>/i)?.[1];
      if (!pre || !/Selected parameters/i.test(pre)) throw new Error("Antwort ohne Messdaten");
      const lines = pre
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      // The first numeric line is the column header ("1"), followed by the values.
      const numeric = lines.filter((line) => /^-?\d+(?:\.\d+)?$/.test(line)).slice(1);
      if (numeric.length !== count) {
        throw new Error(`Erwartet ${count} Werte, erhalten ${numeric.length}`);
      }
      const values = numeric.map(Number);
      if (values.some((v) => !Number.isFinite(v))) throw new Error("Nicht-numerischer Wert");
      return values;
    } catch (error) {
      lastError = error;
      if (attempt < 6) await new Promise((resolve) => setTimeout(resolve, 900 * attempt));
    }
  }
  throw new Error(`OMNIWeb-Abfrage fehlgeschlagen (Länge ${lon}°): ${String(lastError)}`);
}

async function main(): Promise<void> {
  const longitudes = Array.from(
    { length: LONGITUDE_COUNT },
    (_, i) => clean(LONGITUDE_START_DEG + i * LONGITUDE_STEP_DEG),
  );
  const northRows: number[][] = Array.from({ length: NORTH_COUNT }, () => []);
  const southRows: number[][] = Array.from({ length: SOUTH_COUNT }, () => []);
  type CachedProfile = { north: number[]; south: number[] };
  const cache: Record<string, CachedProfile> = {};
  if (existsSync(CACHE)) {
    try {
      Object.assign(cache, JSON.parse(readFileSync(CACHE, "utf8")) as Record<string, CachedProfile>);
    } catch {
      // Ignore a broken cache and fetch everything again.
    }
  }
  for (const [lonKey, cached] of Object.entries(cache)) {
    const index = longitudes.indexOf(Number(lonKey));
    if (index < 0 || cached.north?.length !== NORTH_COUNT || cached.south?.length !== SOUTH_COUNT) {
      continue;
    }
    for (let i = 0; i < NORTH_COUNT; i++) northRows[i][index] = round2(cached.north[i]);
    for (let i = 0; i < SOUTH_COUNT; i++) southRows[i][index] = round2(cached.south[i]);
  }

  let next = 0;
  let done = Object.values(cache).filter(
    (c) => c.north?.length === NORTH_COUNT && c.south?.length === SOUTH_COUNT,
  ).length;
  if (done > 0) console.log(`CGM-Raster: ${Math.min(done, longitudes.length)}/${longitudes.length} aus dem Cache`);
  const worker = async () => {
    for (;;) {
      const index = next++;
      if (index >= longitudes.length) return;
      const lon = longitudes[index];
      if (cache[String(lon)]) continue;
      const [north, south] = await Promise.all([
        fetchProfile(NORTH_START_DEG, NORTH_STOP_DEG, lon, NORTH_COUNT),
        fetchProfile(SOUTH_START_DEG, SOUTH_STOP_DEG, lon, SOUTH_COUNT),
      ]);
      for (let i = 0; i < NORTH_COUNT; i++) northRows[i][index] = round2(north[i]);
      for (let i = 0; i < SOUTH_COUNT; i++) southRows[i][index] = round2(south[i]);
      cache[String(lon)] = { north, south };
      writeFileSync(CACHE, JSON.stringify(cache));
      done++;
      if (done % 12 === 0 || done === longitudes.length) {
        console.log(`CGM-Raster: ${done}/${longitudes.length} Längengrade`);
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

  for (const rows of [northRows, southRows]) {
    for (const row of rows) {
      if (row.length !== LONGITUDE_COUNT || row.some((v) => !Number.isInteger(v))) {
        throw new Error("Unvollständige oder ungültige Rasterzeile");
      }
    }
  }

  const meta = {
    description:
      "CGM-Breite (Grad, 110 km) als Funktion der geographischen Länge und geozentrischen Breite; Bezugsjahr 2025, IGRF-14, Quelle NASA OMNIWeb CGM (GEO -> CGM). Werte in 0,01 Grad, Nord- und Südhalbkugel getrennt; |Breite| < 20 Grad nicht abgedeckt.",
    source: "https://omniweb.gsfc.nasa.gov/vitmo/cgm.html",
    epochYear: EPOCH_YEAR,
    altitudeKm: ALTITUDE_KM,
    unitDeg: 0.01,
    longitudeStartDeg: LONGITUDE_START_DEG,
    longitudeStepDeg: LONGITUDE_STEP_DEG,
    longitudeCount: LONGITUDE_COUNT,
    latitudeStepDeg: LATITUDE_STEP_DEG,
    north: { startLatDeg: NORTH_START_DEG, count: NORTH_COUNT, rows: northRows },
    south: { startLatDeg: SOUTH_START_DEG, count: SOUTH_COUNT, rows: southRows },
  };
  const json = `{\n${Object.entries(meta)
    .map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)}`)
    .join(",\n")}\n}`;
  const ts = `/**\n * Generated by scripts/build-cgm-grid.mts. Do not edit by hand.\n * CGM latitude (0.01 deg) for geocentric latitude/longitude, epoch 2025, 110 km;\n * source NASA OMNIWeb CGM (GEO -> CGM).\n */\nconst CGM_GRID = ${json};\n\nexport default CGM_GRID;\n`;
  writeFileSync(OUT, ts);
  if (existsSync(LEGACY_JSON)) rmSync(LEGACY_JSON);
  console.log(`Geschrieben: ${OUT} (${Buffer.byteLength(ts)} Bytes)`);
}

await main();
