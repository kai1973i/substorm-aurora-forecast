/**
 * Shared sample definition, download/cache and parsing helpers for the IMAGE
 * FUV WIC boundaries (EALB/PALB, Version 2) and OMNI 5-minute solar wind.
 * Used by scripts/convert-oval-satellite-coords.mjs and
 * scripts/check-oval-satellite.mts so both scripts use the same sample.
 *
 * Sample selection (2000-2002):
 *   For each year, among days with at least 1500 valid WIC boundary sectors
 *   and OMNI data, take the day with the lowest and the day with the highest
 *   daily minimum of observed OMNI-AL. Add the GEM reference day 2000-10-03.
 *   The 7 selected days cover 3 storm days, 3 quiet days and 1 GEM day.
 */
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { createInterface } from "node:readline";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const BASE_URL = "https://ramadda.data.bas.ac.uk/repository/entry/get";
export const EALB_URL =
  process.env.EALB_URL ??
  `${BASE_URL}/EALB_wic_v2.txt?entryid=synth%3Afa592594-93e0-4ee1-8268-b031ce21c3ca%3AL3Jhd19ib3VuZGFyaWVzL0VBTEJfd2ljX3YyLnR4dA%3D%3D`;
export const PALB_URL =
  process.env.PALB_URL ??
  `${BASE_URL}/PALB_wic_v2.txt?entryid=synth%3Afa592594-93e0-4ee1-8268-b031ce21c3ca%3AL3Jhd19ib3VuZGFyaWVzL1BBTEJfd2ljX3YyLnR4dA%3D%3D`;
const OMNI_URL = "https://cdaweb.gsfc.nasa.gov/hapi/data?id=OMNI_HRO_5MIN";
const OMNI_PARAMETERS = "BY_GSM,BZ_GSM,flow_speed,Vx,proton_density,T,AL_INDEX";

export const SAMPLE_DAYS = [
  { day: "2000-09-30", role: "Sturmtag" },
  { day: "2000-10-03", role: "GEM-Referenztag (Sturm)" },
  { day: "2000-10-20", role: "Ruhiger Tag" },
  { day: "2001-11-12", role: "Ruhiger Tag" },
  { day: "2001-11-24", role: "Sturmtag" },
  { day: "2002-01-05", role: "Ruhiger Tag" },
  { day: "2002-01-10", role: "Sturmtag" },
];
const SAMPLE_DAY_SET = new Set(SAMPLE_DAYS.map((s) => s.day));

export const SELECTION_NOTE =
  "Je Jahr 2000-2002 der Tag mit dem tiefsten und der Tag mit dem höchsten Tagesminimum von OMNI-AL, sofern mindestens 1500 gültige WIC-Sektoren und OMNI-Daten vorliegen; dazu der GEM-Referenztag 2000-10-03. Die Auswahl nutzt beobachtetes AL, nicht das Modell.";

async function ensureDownloaded(url, path, minSize) {
  if (existsSync(path) && statSync(path).size > minSize) return;
  console.log(`Lade ${url}`);
  const res = await fetch(url, { signal: AbortSignal.timeout(180_000) });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} für ${url}`);
  mkdirSync(dirname(path), { recursive: true });
  await pipeline(Readable.fromWeb(res.body), createWriteStream(path));
}

async function parseBoundaries(path) {
  const map = new Map();
  const rl = createInterface({
    input: createReadStream(path),
    crlfDelay: Infinity,
  });
  for await (const line of rl) {
    if (!line.trim() || line.startsWith("#")) continue;
    const p = line.trim().split(/\s+/);
    if (p.length < 26) continue;
    const year = Number(p[0]);
    const t = Date.UTC(year, 0, 1) + Number(p[1]) * 1000;
    if (!SAMPLE_DAY_SET.has(new Date(t).toISOString().slice(0, 10))) continue;
    map.set(t, p.slice(2, 26).map(Number));
  }
  return map;
}

/** Load both boundary files and return maps time -> 24 MLT bin latitudes. */
export async function loadSatelliteBoundaries(cacheDir) {
  const ealbPath = join(cacheDir, "EALB_wic_v2.txt");
  const palbPath = join(cacheDir, "PALB_wic_v2.txt");
  await Promise.all([
    ensureDownloaded(EALB_URL, ealbPath, 1_000_000),
    ensureDownloaded(PALB_URL, palbPath, 1_000_000),
  ]);
  const [ealb, palb] = await Promise.all([
    parseBoundaries(ealbPath),
    parseBoundaries(palbPath),
  ]);
  const satelliteTimes = Array.from(ealb.keys())
    .filter((t) => palb.has(t))
    .sort((a, b) => a - b);
  return { ealb, palb, satelliteTimes };
}

function parseOmniValue(text) {
  const v = Number(text);
  // OMNI fill values are 9999.99 (IMF), 99999.9 (speed) and negative fills.
  return text !== "" && Number.isFinite(v) && v > -9000 && v < 9000 ? v : null;
}

/**
 * Load 5-minute OMNI solar wind (By, Bz, v, AL) for each sample day plus the
 * previous 7 h (17:00 UTC of the day before) for the WINDMI spin-up.
 */
export async function loadSolarWind(cacheDir) {
  const result = {};
  for (const { day } of SAMPLE_DAYS) {
    const dayStart = Date.parse(`${day}T00:00:00Z`);
    const start = dayStart - 7 * 3600 * 1000;
    const end = dayStart + 24 * 3600 * 1000;
    const iso = (t) => new Date(t).toISOString();
    const url =
      `${OMNI_URL}&time.min=${iso(start)}&time.max=${iso(end)}` +
      `&parameters=${OMNI_PARAMETERS}`;
    const path = join(cacheDir, "omni", `omni_${day}.csv`);
    await ensureDownloaded(url, path, 1000);
    const sw = { times: [], by: [], bz: [], v: [], al: [] };
    for (const line of readFileSync(path, "utf8").trim().split(/\r?\n/)) {
      const p = line.split(",");
      if (p.length < 8) continue;
      const t = Date.parse(p[0]);
      if (!Number.isFinite(t) || t < start || t >= end) continue;
      sw.times.push(t);
      sw.by.push(parseOmniValue(p[1]));
      sw.bz.push(parseOmniValue(p[2]));
      sw.v.push(parseOmniValue(p[3]));
      sw.al.push(parseOmniValue(p[7]));
    }
    result[day] = sw;
  }
  return result;
}
