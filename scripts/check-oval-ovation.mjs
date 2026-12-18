/**
 * Live comparison of the Feldstein-Starkov auroral oval with NOAA SWPC OVATION.
 *
 * The app's live pipeline (getLiveForecast in src/lib/live.ts) supplies the oval
 * (MLAT at MLT) for the expected Earth time (latest 5-min bin + L1 travel time).
 * NOAA's OVATION
 * 30-90 min forecast supplies the probability of visible aurora on a 1-degree
 * geographic grid (0-359 E, -90..90 N) at its own forecast time:
 *   https://services.swpc.noaa.gov/json/ovation_aurora_latest.json
 *
 * OVATION has no oval boundary. We define boundaries from a probability
 * threshold: within +/-1 h of an MLT hour, the equatorward boundary is the
 * lowest magnetic latitude with probability >= threshold and the poleward
 * boundary is the highest. Thresholds 5 %, 10 % (primary) and 20 % are compared
 * to show the sensitivity. For the 10 % threshold the current product often
 * has no signal on the dayside, so only MLT hours with at least one cell are
 * evaluated.
 *
 * OVATION uses geographic coordinates. They are converted to geomagnetic
 * (centered dipole) coordinates with the IGRF-14 / WMM2025 geomagnetic north
 * pole (80.85 N, 72.76 W) and the subsolar point at the OVATION forecast time.
 * MLT = 12 + (magnetic longitude - magnetic longitude of subsolar point) / 15.
 * The app's oval uses corrected geomagnetic latitude (CGM); the difference to
 * the centered dipole is not corrected here and is part of the deviation.
 *
 * Run:  node --experimental-strip-types scripts/check-oval-ovation.mjs
 * Env:  OVATION_URL, OUT
 * Writes public/data/validation-oval-live.json
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { getLiveForecast } from "../src/lib/live.ts";

const OVATION_URL =
  process.env.OVATION_URL ??
  "https://services.swpc.noaa.gov/json/ovation_aurora_latest.json";
const OUT = process.env.OUT ?? "public/data/validation-oval-live.json";

const THRESHOLDS = [5, 10, 20];
const PRIMARY_THRESHOLD = 10;
const SECTORS = [0, 6, 12, 18];
const HALF_WINDOW_HOURS = 1;
const OVAL_STEP_HOURS = 0.25;

// IGRF-14 (2025) / WMM2025 centered dipole north pole.
const GEOMAGNETIC_POLE_LAT = 80.85;
const GEOMAGNETIC_POLE_LON = -72.76;
const MIN_LAT = 35;
const DEG = Math.PI / 180;

const round1 = (x) => +x.toFixed(1);
const round2 = (x) => +x.toFixed(2);
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

function mltDistance(a, b) {
  const d = Math.abs(a - b) % 24;
  return Math.min(d, 24 - d);
}

/** Geodetic geographic point -> geomagnetic (centered dipole) lat/lon. */
function geographicToDipole(latDeg, lonDeg) {
  const p = GEOMAGNETIC_POLE_LAT * DEG;
  const lat = latDeg * DEG;
  const dlon = (lonDeg - GEOMAGNETIC_POLE_LON) * DEG;
  const x1 = Math.cos(lat) * Math.cos(dlon);
  const y1 = Math.cos(lat) * Math.sin(dlon);
  const z1 = Math.sin(lat);
  const x2 = Math.sin(p) * x1 - Math.cos(p) * z1;
  const y2 = y1;
  const z2 = Math.cos(p) * x1 + Math.sin(p) * z1;
  return {
    lat: Math.asin(Math.max(-1, Math.min(1, z2))) / DEG,
    lon: Math.atan2(y2, x2) / DEG,
  };
}

/** Low-precision subsolar point (declination, longitude) for a UTC time. */
function subsolarPoint(date) {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const n = jd - 2451545.0;
  const L = (280.46 + 0.9856474 * n) % 360;
  const g = (((357.528 + 0.9856003 * n) % 360) * Math.PI) / 180;
  const lambda =
    ((L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * Math.PI) / 180;
  const eps = ((23.439 - 0.0000004 * n) * Math.PI) / 180;
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda)) / DEG;
  let gmst = (18.697374558 + 24.06570982441908 * n) % 24;
  if (gmst < 0) gmst += 24;
  let lon = ra - gmst * 15;
  lon = ((((lon + 180) % 360) + 360) % 360) - 180;
  return { lat: dec / DEG, lon };
}

/** Lowest and highest dipole latitude with probability >= threshold near one MLT. */
function ovationBoundary(cells, threshold, mltCenter, halfWindow) {
  let eq = Infinity;
  let pole = -Infinity;
  let n = 0;
  let maxProbability = 0;
  for (const c of cells) {
    if (c.probability < threshold) continue;
    if (mltDistance(c.mlt, mltCenter) > halfWindow) continue;
    if (c.mlat < eq) eq = c.mlat;
    if (c.mlat > pole) pole = c.mlat;
    if (c.probability > maxProbability) maxProbability = c.probability;
    n++;
  }
  if (n === 0) return null;
  return {
    equatorwardLat: eq,
    polewardLat: pole,
    width: pole - eq,
    cells: n,
    maxProbability,
  };
}

async function fetchJson(url, label) {
  const res = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`${label}: HTTP ${res.status} von ${url}`);
  return res.json();
}

const forecast = await getLiveForecast(true);
const ovation = await fetchJson(OVATION_URL, "OVATION");
const oval = forecast?.oval;
if (!oval) throw new Error("Die Live-Antwort enthält kein Oval (oval = null).");
if (!Array.isArray(ovation?.coordinates)) {
  throw new Error("OVATION-Antwort enthält keine coordinates.");
}

const earthTime = oval.earthTime;
const ovationForecastTime = ovation["Forecast Time"];
const ovationObservationTime = ovation["Observation Time"];

// Geographic OVATION cells -> dipole MLAT/MLT at the OVATION forecast time.
const ovationDate = new Date(ovationForecastTime);
const sun = subsolarPoint(ovationDate);
const sunMagnetic = geographicToDipole(sun.lat, sun.lon);
const cells = [];
for (const [lon, lat, probability] of ovation.coordinates) {
  if (!(lat >= MIN_LAT)) continue;
  const m = geographicToDipole(lat, lon);
  if (m.lat < MIN_LAT) continue;
  let mlt = (((m.lon - sunMagnetic.lon) / 15 + 12) % 24 + 24) % 24;
  cells.push({
    latGeographic: lat,
    lonGeographic: lon,
    probability,
    mlat: m.lat,
    mlt,
  });
}
const northCells = cells.filter((c) => c.probability > 0);
const maxProbabilityNorth = northCells.reduce(
  (m, c) => Math.max(m, c.probability),
  0,
);

const ovalIndex = (mlt) => Math.round(mlt / OVAL_STEP_HOURS);

const sectorRows = SECTORS.map((mlt) => {
  const idx = ovalIndex(mlt);
  const model = {
    polewardLat: oval.polewardLat[idx],
    equatorwardLat: oval.equatorwardLat[idx],
    diffuseLat: oval.diffuseLat[idx],
    width: round2(oval.polewardLat[idx] - oval.equatorwardLat[idx]),
  };
  const byThreshold = {};
  for (const th of THRESHOLDS) {
    const b = ovationBoundary(cells, th, mlt, HALF_WINDOW_HOURS);
    byThreshold[th] = b
      ? {
          equatorwardLat: round1(b.equatorwardLat),
          polewardLat: round1(b.polewardLat),
          width: round1(b.width),
          cells: b.cells,
          maxProbability: b.maxProbability,
        }
      : null;
  }
  const ovPrimary = byThreshold[PRIMARY_THRESHOLD];
  return {
    mlt,
    model,
    ovationThresholds: byThreshold,
    differencePrimary: ovPrimary
      ? {
          note: "OVATION minus model, degrees",
          equatorwardLat: round1(ovPrimary.equatorwardLat - model.equatorwardLat),
          polewardLat: round1(ovPrimary.polewardLat - model.polewardLat),
          width: round1(ovPrimary.width - model.width),
        }
      : null,
  };
});

const thresholdRows = THRESHOLDS.map((th) => {
  const hours = [];
  for (let mlt = 0; mlt < 24; mlt++) {
    const b = ovationBoundary(cells, th, mlt, HALF_WINDOW_HOURS);
    if (!b) continue;
    const idx = ovalIndex(mlt);
    const modelEq = oval.equatorwardLat[idx];
    const modelPole = oval.polewardLat[idx];
    const modelWidth = modelPole - modelEq;
    hours.push({
      mlt,
      ovation: {
        equatorwardLat: round1(b.equatorwardLat),
        polewardLat: round1(b.polewardLat),
        width: round1(b.width),
        cells: b.cells,
      },
      model: {
        equatorwardLat: modelEq,
        polewardLat: modelPole,
        width: round2(modelWidth),
      },
      difference: {
        equatorwardLat: round1(b.equatorwardLat - modelEq),
        polewardLat: round1(b.polewardLat - modelPole),
        width: round1(b.width - modelWidth),
      },
    });
  }
  const eqDiff = hours.map((h) => h.difference.equatorwardLat);
  const poleDiff = hours.map((h) => h.difference.polewardLat);
  const widthDiff = hours.map((h) => h.difference.width);
  return {
    thresholdPercent: th,
    mltHoursDefined: hours.length,
    mltHours: hours.map((h) => h.mlt),
    meanOvation: {
      equatorwardLat: round1(mean(hours.map((h) => h.ovation.equatorwardLat))),
      polewardLat: round1(mean(hours.map((h) => h.ovation.polewardLat))),
      width: round1(mean(hours.map((h) => h.ovation.width))),
    },
    meanModel: {
      equatorwardLat: round1(mean(hours.map((h) => h.model.equatorwardLat))),
      polewardLat: round1(mean(hours.map((h) => h.model.polewardLat))),
      width: round1(mean(hours.map((h) => h.model.width))),
    },
    difference: {
      note: "OVATION minus model, degrees; over MLT hours with OVATION signal",
      equatorwardBias: round1(mean(eqDiff)),
      equatorwardMae: round1(mean(eqDiff.map(Math.abs))),
      polewardBias: round1(mean(poleDiff)),
      polewardMae: round1(mean(poleDiff.map(Math.abs))),
      widthBias: round1(mean(widthDiff)),
      widthMae: round1(mean(widthDiff.map(Math.abs))),
    },
    hours,
  };
});

const ovationTime = Date.parse(ovationForecastTime);
const ovalTime = Date.parse(earthTime);
const observationTime = Date.parse(ovationObservationTime);

const result = {
  checkedAt: new Date().toISOString(),
  forecastUrl: "src/lib/live.ts (getLiveForecast)",
  ovationUrl: OVATION_URL,
  app: {
    fetchedAt: forecast.fetchedAt,
    solarWindTime: forecast.current?.time ?? null,
    magLatest: forecast.source?.magLatest ?? null,
    delayMinutes: forecast.delayMinutes,
    alNow: forecast.windmi?.alNow ?? null,
    inputAl: oval.inputAl,
    usedAl: oval.usedAl,
    clamped: oval.clamped,
    earthTime,
    current: forecast.current,
    sectors: oval.sectors,
  },
  ovation: {
    observationTime: ovationObservationTime,
    forecastTime: ovationForecastTime,
    gridCells: ovation.coordinates.length,
    northCellsWithProbability: northCells.length,
    maxProbabilityNorth,
    forecastLeadMinutes: round1((ovationTime - observationTime) / 60000),
  },
  alignment: {
    ovationForecastMinusOvalEarthTimeMinutes: round1(
      (ovationTime - ovalTime) / 60000,
    ),
    note: "Positive = OVATION is valid later than the oval Earth time.",
  },
  coordinates: {
    ovationToGeomagnetic: "centered dipole (IGRF-14 / WMM2025)",
    geomagneticPoleLat: GEOMAGNETIC_POLE_LAT,
    geomagneticPoleLon: GEOMAGNETIC_POLE_LON,
    subsolarPointAtOvationForecast: {
      lat: round2(sun.lat),
      lon: round2(sun.lon),
    },
    mltFormula: "12 + (dipole_lon - dipole_lon_subsolar) / 15 (hours, mod 24)",
    halfWindowHours: HALF_WINDOW_HOURS,
    primaryThresholdPercent: PRIMARY_THRESHOLD,
  },
  sectors: sectorRows,
  thresholds: thresholdRows,
};

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(result, null, 2) + "\n");

console.log(`Geschrieben: ${OUT}`);
console.log(
  `App: ${forecast.fetchedAt}; AL ${oval.inputAl} nT -> |AL| ${oval.usedAl} nT; Erde ${earthTime}`,
);
console.log(
  `OVATION: Beobachtung ${ovationObservationTime}; Vorhersage ${ovationForecastTime}; Δ Vorhersage − Erde ${result.alignment.ovationForecastMinusOvalEarthTimeMinutes} min; Nord max ${maxProbabilityNorth} %`,
);
console.log("\nSektoren (Grenzen in MLAT-Grad; Abweichung = OVATION − Modell):");
for (const s of sectorRows) {
  const o = s.ovationThresholds[PRIMARY_THRESHOLD];
  console.log(
    `MLT ${String(s.mlt).padStart(2, "0")}: Modell ${s.model.equatorwardLat.toFixed(1)}–${s.model.polewardLat.toFixed(1)} (${s.model.width.toFixed(1)}) | OVATION 10 % ${
      o ? `${o.equatorwardLat.toFixed(1)}–${o.polewardLat.toFixed(1)} (${o.width.toFixed(1)})` : "kein Signal"
    }`,
  );
}
console.log("\nSchwellen (alle MLT-Stunden mit Signal; Abweichung = OVATION − Modell):");
for (const t of thresholdRows) {
  console.log(
    `Schwelle ${t.thresholdPercent} %: ${t.mltHoursDefined}/24 h | OVATION eq ${t.meanOvation.equatorwardLat}°, pol ${t.meanOvation.polewardLat}°, Breite ${t.meanOvation.width}° | Modell eq ${t.meanModel.equatorwardLat}°, pol ${t.meanModel.polewardLat}°, Breite ${t.meanModel.width}° | Δ eq ${t.difference.equatorwardBias}° (MAE ${t.difference.equatorwardMae}°), Δ pol ${t.difference.polewardBias}° (MAE ${t.difference.polewardMae}°), Δ Breite ${t.difference.widthBias}° (MAE ${t.difference.widthMae}°)`,
  );
}
