/**
 * Validate the ground-based substorm detection (latitude ring of
 * magnetometers, src/lib/ground-substorm.ts) against OMNI AL onsets.
 *
 * Input:
 *   --ring-dir DIR   DIR/<code>_<year>-MM.csv, 1-min INTERMAGNET xyzf data from
 *                    BGS GIN HAPI (columns Time,X,Y,Z,F).
 *   --omni-dir DIR   DIR/al1m_<year>.csv, 1-min OMNI AL (CDAWeb HAPI).
 *   --year YYYY      default 2016.
 *   --out FILE       default public/data/validation-ground-substorm.json.
 *
 * Comparison:
 * - AL onsets: Newell & Gjerloev (2011) criteria, identical to
 *   scripts/evaluate-live-log.mts.
 * - Ground onsets: same criteria applied to the ring IL index (lower envelope
 *   of deltaX across the ring stations).
 * - Matched if ground onset lies within +-15 min of an AL onset.
 * - Pearson correlation between IL and AL on common valid minutes.
 *
 * Run (data are not in the repository, download them first):
 *   node --experimental-strip-types scripts/validate-ground-substorm.mts \
 *     --ring-dir /tmp/ring2016 --omni-dir /tmp/omni
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  analyzeRing,
  detectOnsets,
  RING_BASELINE_FROM_MIN,
  RING_BASELINE_TO_MIN,
  RING_MIN_BASELINE_VALUES,
  RING_MIN_STATIONS,
  RING_STATIONS,
  type RingStationSeries,
} from "../src/lib/ground-substorm.ts";

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const YEAR = Number(arg("year", "2016"));
const RING_DIR = arg("ring-dir", `/tmp/ring${YEAR}`);
const OMNI_DIR = arg("omni-dir", "/tmp/omni");
const OUT = arg("out", "public/data/validation-ground-substorm.json");
const MATCH_MIN = 15;
const MIN = 60_000;
const WARMUP_MIN = RING_BASELINE_FROM_MIN;

const clean = (x: number) => (Number.isFinite(x) && Math.abs(x) < 90_000 ? x : NaN);
const round = (x: number | null, d = 4): number | null => {
  if (x === null || !Number.isFinite(x)) return null;
  const f = 10 ** d;
  return Math.round(x * f) / f;
};

const t0 = Date.UTC(YEAR, 0, 1, 0, 0);
const t1 = Date.UTC(YEAR + 1, 0, 1, 0, 0);
const N = Math.round((t1 - t0) / MIN);

// --- Ring data: one grid per station ---
const series: RingStationSeries[] = [];
const stationValid: Record<string, { samples: number; fraction: number }> = {};
for (const s of RING_STATIONS) {
  const times: number[] = [];
  const x: number[] = [];
  for (let m = 1; m <= 12; m++) {
    const file = join(RING_DIR, `${s.code.toLowerCase()}_${YEAR}-${String(m).padStart(2, "0")}.csv`);
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      if (!/^\d{4}-/.test(line)) continue;
      const p = line.split(",");
      const t = Date.parse(p[0]);
      const v = clean(Number(p[1]));
      if (!Number.isFinite(t) || !Number.isFinite(v)) continue;
      times.push(t);
      x.push(v);
    }
  }
  series.push({ code: s.code, times, x });
}

console.log("Analysiere Breitengrad-Ring ...");
const analysis = analyzeRing(series, t1 - MIN, N);
for (const s of RING_STATIONS) {
  const d = analysis.delta[s.code];
  let valid = 0;
  if (d) for (const v of d) if (v !== null) valid++;
  stationValid[s.code] = { samples: valid, fraction: round(valid / N) ?? 0 };
}

let validIl = 0;
for (const v of analysis.il) if (v !== null) validIl++;

// --- AL data and onsets ---
const alFile = join(OMNI_DIR, `al1m_${YEAR}.csv`);
if (!existsSync(alFile)) throw new Error(`AL-Datei fehlt: ${alFile}`);
const alTimes: number[] = [];
const alValues: (number | null)[] = [];
for (const line of readFileSync(alFile, "utf8").split(/\r?\n/)) {
  const p = line.split(",");
  const t = Date.parse(p[0]);
  if (!Number.isFinite(t)) continue;
  const v = p[1] === undefined || p[1] === "" ? NaN : Number(p[1]);
  alTimes.push(t);
  alValues.push(Number.isFinite(v) ? v : null);
}
const alOnsets = detectOnsets(alTimes, alValues);
const alMap = new Map<number, number>();
for (let i = 0; i < alTimes.length; i++) {
  const v = alValues[i];
  if (v !== null) alMap.set(alTimes[i], v);
}

// --- Evaluation window: skip warm-up at the start of the year ---
const evalStart = t0 + WARMUP_MIN * MIN;
const alEval = alOnsets.filter((t) => t >= evalStart && t < t1);
const groundAll = analysis.onsets;
const groundEval = groundAll.filter((t) => t >= evalStart && t < t1);
const within = (a: number, b: number, tolMin: number) => Math.abs(a - b) <= tolMin * MIN;

const matchedAl: number[] = [];
const offsets: number[] = [];
for (const T of alEval) {
  let best: number | null = null;
  for (const G of groundEval) {
    if (within(T, G, MATCH_MIN) && (best === null || Math.abs(G - T) < Math.abs(best - T))) best = G;
  }
  if (best !== null) {
    matchedAl.push(T);
    offsets.push((best - T) / MIN);
  }
}
const matchedGround: number[] = [];
const groundOffsets: number[] = [];
for (const G of groundEval) {
  let best: number | null = null;
  for (const T of alEval) {
    if (within(T, G, MATCH_MIN) && (best === null || Math.abs(G - T) < Math.abs(G - best))) best = T;
  }
  if (best !== null) {
    matchedGround.push(G);
    groundOffsets.push((G - best) / MIN);
  }
}
offsets.sort((a, b) => a - b);
groundOffsets.sort((a, b) => a - b);
const median = (a: number[]) => (a.length ? a[Math.floor(a.length / 2)] : null);

// --- Correlation IL vs AL ---
let n = 0;
let sumX = 0;
let sumY = 0;
let sumXX = 0;
let sumYY = 0;
let sumXY = 0;
for (let i = 0; i < N; i++) {
  const t = t0 + i * MIN;
  const il = analysis.il[i];
  const al = alMap.get(t);
  if (il === null || al === undefined) continue;
  n++;
  sumX += il;
  sumY += al;
  sumXX += il * il;
  sumYY += al * al;
  sumXY += il * al;
}
const corr =
  n > 1
    ? (n * sumXY - sumX * sumY) /
      Math.sqrt((n * sumXX - sumX * sumX) * (n * sumYY - sumY * sumY))
    : NaN;

// --- Monthly breakdown ---
const monthly: {
  month: number;
  alOnsets: number;
  groundOnsets: number;
  matchedAl: number;
  hitRate: number | null;
  corr: number | null;
}[] = [];
for (let m = 0; m < 12; m++) {
  const a = Date.UTC(YEAR, m, 1);
  const b = Date.UTC(YEAR, m + 1, 1);
  const alM = alEval.filter((t) => t >= a && t < b);
  const grM = groundEval.filter((t) => t >= a && t < b);
  let hit = 0;
  for (const T of alM) if (grM.some((G) => within(T, G, MATCH_MIN))) hit++;
  let nm = 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < N; i++) {
    const t = t0 + i * MIN;
    if (t < a || t >= b) continue;
    const il = analysis.il[i];
    const al = alMap.get(t);
    if (il === null || al === undefined) continue;
    nm++;
    sx += il;
    sy += al;
    sxx += il * il;
    syy += al * al;
    sxy += il * al;
  }
  const c = nm > 1 ? (nm * sxy - sx * sy) / Math.sqrt((nm * sxx - sx * sx) * (nm * syy - sy * sy)) : NaN;
  monthly.push({
    month: m + 1,
    alOnsets: alM.length,
    groundOnsets: grM.length,
    matchedAl: hit,
    hitRate: alM.length ? round(hit / alM.length) : null,
    corr: round(c),
  });
}

const hitRate = alEval.length ? matchedAl.length / alEval.length : null;
const precision = groundEval.length ? matchedGround.length / groundEval.length : null;
const result = {
  title: "Bodenbasierte Substurmerkennung mit einem Breitengrad-Ring",
  year: YEAR,
  stations: RING_STATIONS.map((s) => ({
    ...s,
    validFraction: stationValid[s.code]?.fraction ?? 0,
  })),
  method: {
    index: "IL(t) = min over stations of deltaX(t); deltaX = X(t) - median(X over [t-120 min, t-60 min])",
    baselineFromMin: RING_BASELINE_FROM_MIN,
    baselineToMin: RING_BASELINE_TO_MIN,
    minBaselineValues: RING_MIN_BASELINE_VALUES,
    minStations: RING_MIN_STATIONS,
    onsetCriteria: "Newell & Gjerloev (2011) on IL: -15/-30/-45 nT in 1/2/3 min, mean decrease > 100 nT over next 26 min (>= 21 valid), refractory 30 min",
    matchWindowMin: MATCH_MIN,
  },
  coverage: {
    minutes: N,
    validIlMinutes: validIl,
    validIlFraction: round(validIl / N),
  },
  alOnsetsTotal: alOnsets.length,
  alOnsetsEvaluable: alEval.length,
  groundOnsetsEvaluable: groundEval.length,
  matchedAlOnsets: matchedAl.length,
  hitRate: round(hitRate),
  matchedGroundOnsets: matchedGround.length,
  precision: round(precision),
  unmatchedGroundOnsets: groundEval.length - matchedGround.length,
  offsetMedianMin: round(median(offsets), 1),
  offsetGroundMedianMin: round(median(groundOffsets), 1),
  commonValidMinutes: n,
  correlationIlAl: round(corr),
  medianIl: n ? round(sumX / n, 1) : null,
  medianAl: n ? round(sumY / n, 1) : null,
  monthly,
};

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(result, null, 2) + "\n");
console.log(JSON.stringify(result, null, 2));
