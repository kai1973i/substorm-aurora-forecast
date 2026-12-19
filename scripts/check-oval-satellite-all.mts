/**
 * Comparison of the Feldstein-Starkov auroral oval with satellite auroral
 * boundaries from IMAGE FUV WIC (version 2) on ALL available WIC days
 * (May 2000 - October 2002, about 734 days with valid boundaries).
 *
 * This extends scripts/check-oval-satellite.mts (7 selected days) to the full
 * archive. Method, model, sample definition per day and metrics are identical
 * to the 7-day study:
 *   - WINDMI with nominal parameters (lambda_AL = 3275 A/nT) driven by the
 *     previous 7 h of 5-minute OMNI solar wind (By, Bz, v), restarted from zero
 *     for every 5-min OMNI step (sliding 7 h window, like the 7-day script).
 *   - Feldstein-Starkov oval from |WINDMI AL| clamped to 18-650 nT.
 *   - Satellite boundaries EALB/PALB from:
 *     Chisham, G. (2022): Ionospheric boundaries derived from IMAGE satellite
 *     mission data (May 2000 - October 2002) - VERSION 2.0. NERC EDS UK Polar
 *     Data Centre, doi:10.5285/fa592594-93e0-4ee1-8268-b031ce21c3ca.
 *   - Deviation = satellite (CGM) minus model (CGM) in degrees MLAT.
 *   - Additional comparison against the model diffuse-aurora boundary (m = 2)
 *     and an AACGM baseline for the same sample.
 *
 * Coordinate conversion AACGM -> CGM
 * ----------------------------------
 * The exact conversion (AACGM-v2 -> geographic -> IGRF-14 field-line trace to
 * the dipole equator, see scripts/aacgm_to_cgm.c) needs about 5-40 ms per
 * point; the full archive has millions of boundary points. Therefore the
 * script builds two lookup tables with the same C tools once per cache and
 * interpolates them:
 *   1. CGM latitude: per year (2000, 2001, 2002) on a 0.5 deg AACGM latitude
 *      grid (50-85 deg) and the 24 WIC MLT bin centres at one mid-year date
 *      (2 July 12:00 UTC). The CGM latitude depends only weakly on time
 *      (diurnal/annual range about 0.08 deg); linear interpolation in AACGM
 *      latitude.
 *   2. CGM MLT: hourly grid over the whole period 2000-05-01 to 2002-11-01 for
 *      the 24 WIC MLT bins and 7 AACGM latitudes (30, 40, 50, 60, 70, 80,
 *      85 deg). CGM MLT is computed with the faster helper
 *      scripts/lib/aacgm_mlt_fast.c, which uses the same AACGM-v2 and Sun
 *      geometry as scripts/aacgm_to_cgm.c but skips the field-line trace
 *      (CGM MLT does not need it; output MLT is identical to the full tool).
 *      Linear interpolation in time and AACGM latitude.
 * The approximation is checked against the exact table of the 7-day study
 * (public/data/validation-oval-satellite-cgm.json) on every run; the errors
 * are stored in meta.approximation.validation.
 *
 * Cache and data (all public, no login):
 *   OVAL_ALL_CACHE  cache directory (default /tmp/oval-all)
 *   OMNI_DIR        directory with omni_YYYY.csv (default /tmp/omni)
 *   OUT             output path (default public/data/validation-oval-satellite-all.json)
 *   OVAL_ALL_SHARDS number of worker processes (default 4)
 *   OVAL_ALL_DAYS   optional comma-separated day list (e.g. for checks)
 *
 * Data download (only if missing):
 *   EALB_wic_v2.txt, PALB_wic_v2.txt (UK Polar Data Centre, URLs below)
 *   OMNI_HRO_5MIN (NASA CDAWeb HAPI) 2000-04-30T17:00 to 2002-12-31 (yearly
 *   files omni_2000.csv, omni_2001.csv, omni_2002.csv in OMNI_DIR).
 *   AACGM-v2 C library and IGRF-14 coefficients (as in
 *   scripts/convert-oval-satellite-coords.mjs).
 *
 * Runtime: about 1 min with 4 workers and warm cache (59 s in the reference
 * run). Building the lookup tables from scratch adds about 1.5 min.
 *
 * Run:  node --experimental-strip-types scripts/check-oval-satellite-all.mts
 * Writes public/data/validation-oval-satellite-all.json
 */
import { spawn, execFileSync } from "node:child_process";
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { simulateWindmi } from "../src/lib/windmi.ts";
import { predictAuroralOval, OVAL_MLT_STEP_HOURS } from "../src/lib/auroral-oval.ts";
import { EALB_URL, PALB_URL } from "./lib/oval-satellite-data.mjs";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = dirname(SCRIPT_DIR);
const CACHE = resolve(process.env.OVAL_ALL_CACHE ?? "/tmp/oval-all");
const OMNI_DIR = resolve(process.env.OMNI_DIR ?? "/tmp/omni");
const OUT = resolve(process.env.OUT ?? join(REPO_ROOT, "public/data/validation-oval-satellite-all.json"));
const EXACT_TABLE = join(REPO_ROOT, "public/data/validation-oval-satellite-cgm.json");
const PARTS_DIR = join(CACHE, "parts");
const SHARD_COUNT = Math.max(1, Number(process.env.OVAL_ALL_SHARDS ?? 4));
const SHARD_ENV = process.env.OVAL_ALL_SHARD ?? "";
const DAYS_FILTER = process.env.OVAL_ALL_DAYS
  ? new Set(process.env.OVAL_ALL_DAYS.split(",").map((s) => s.trim()).filter(Boolean))
  : null;
const INTERNAL = process.env.OVAL_ALL_INTERNAL ?? "";

const ALTITUDE_KM = 110;
const DIPOLE_POLE = { lat: 79.568324685, lon: -71.570022899 };
const CGM_POLE = { lat: 81.68, lon: 277.66 };
const AACGM_LIB_URL = "https://superdarn.thayer.dartmouth.edu/aacgm/c_aacgm_v2.7.tar";
const AACGM_COEFFS_URL = "https://superdarn.thayer.dartmouth.edu/aacgm/aacgm_coeffs-14.tar";

const MLTS = Array.from({ length: 24 }, (_, i) => i + 0.5);
const LAT_TABLE_YEARS = [2000, 2001, 2002];
const LAT_TABLE_LATS = Array.from({ length: 71 }, (_, i) => 50 + 0.5 * i);
const MLT_TABLE_START_MS = Date.UTC(2000, 4, 1, 0, 0, 0);
const MLT_TABLE_END_MS = Date.UTC(2002, 10, 1, 0, 0, 0);
const MLT_TABLE_HOURS = (MLT_TABLE_END_MS - MLT_TABLE_START_MS) / 3600000 + 1;
const MLT_TABLE_LATS = [30, 40, 50, 60, 70, 80, 85];
const MLT_TABLE_SIZE = MLT_TABLE_HOURS * MLT_TABLE_LATS.length * 24;

const SECTORS = [
  { label: "00-06 MLT (Nacht)", from: 0, to: 6 },
  { label: "06-12 MLT (Morgen)", from: 6, to: 12 },
  { label: "12-18 MLT (Tag)", from: 12, to: 18 },
  { label: "18-24 MLT (Abend)", from: 18, to: 24 },
];
const ACTIVITY_LABELS = ["Aktiv (beobachtetes AL <= -100 nT)", "Ruhig (beobachtetes AL > -100 nT)"];

const SPINUP_HOURS = 7;
const SPINUP_STEPS = (SPINUP_HOURS * 60) / 5;
const HORIZON_MS = 60 * 60 * 1000;

const round1 = (x: number) => Math.round(x * 10) / 10;
const round2 = (x: number) => Math.round(x * 100) / 100;
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

// ---------------------------------------------------------------------------
// Cache: WIC files, tools, tables
// ---------------------------------------------------------------------------
async function download(url: string, path: string, minSize: number): Promise<void> {
  if (existsSync(path) && statSync(path).size > minSize) return;
  console.log(`Lade ${url}`);
  const res = await fetch(url, { signal: AbortSignal.timeout(240_000) });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} für ${url}`);
  mkdirSync(dirname(path), { recursive: true });
  await pipeline(Readable.fromWeb(res.body as never), createWriteStream(path));
}

function runTool(binary: string, args: string[], input: string, env: NodeJS.ProcessEnv) {
  return execFileSync(binary, args, {
    input,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    env,
  });
}

function toolEnv(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    AACGM_v2_DAT_PREFIX: join(CACHE, "aacgm_coeffs-14-"),
    IGRF_COEFFS: join(CACHE, "igrf14coeffs.txt"),
  };
}

async function ensureTools(): Promise<{ full: string; mlt: string }> {
  mkdirSync(CACHE, { recursive: true });
  const full = join(CACHE, "aacgm_to_cgm");
  const mlt = join(CACHE, "mlt_fast");
  const fullSource = join(SCRIPT_DIR, "aacgm_to_cgm.c");
  const mltSource = join(SCRIPT_DIR, "lib/aacgm_mlt_fast.c");
  const needGcc =
    !existsSync(join(CACHE, "aacgmlib_v2.c")) ||
    !existsSync(join(CACHE, "igrf14coeffs.txt")) ||
    !existsSync(full) ||
    statSync(full).mtimeMs < statSync(fullSource).mtimeMs ||
    !existsSync(mlt) ||
    statSync(mlt).mtimeMs < statSync(mltSource).mtimeMs;
  if (!needGcc) return { full, mlt };

  const libTar = join(CACHE, "c_aacgm_v2.7.tar");
  const coeffsTar = join(CACHE, "aacgm_coeffs-14.tar");
  await download(AACGM_LIB_URL, libTar, 100_000);
  await download(AACGM_COEFFS_URL, coeffsTar, 100_000);
  if (!existsSync(join(CACHE, "aacgmlib_v2.c"))) {
    execFileSync("tar", ["xf", libTar], { cwd: CACHE, stdio: "inherit" });
  }
  if (!existsSync(join(CACHE, "aacgm_coeffs-14-2000.asc"))) {
    execFileSync("tar", ["xf", coeffsTar], { cwd: CACHE, stdio: "inherit" });
  }
  const igrfHeader = join(CACHE, "igrflib.h");
  const header = readFileSync(igrfHeader, "utf8");
  const patched = header.replace("#define IGRF_FIRST_EPOCH 1590", "#define IGRF_FIRST_EPOCH 1900");
  if (patched !== header) writeFileSync(igrfHeader, patched);

  const libs = ["aacgmlib_v2.c", "igrflib.c", "astalglib.c", "mlt_v2.c", "rtime.c"];
  if (!existsSync(full) || statSync(full).mtimeMs < statSync(fullSource).mtimeMs) {
    console.log("Baue aacgm_to_cgm ...");
    execFileSync("gcc", ["-O2", "-I.", "-o", full, fullSource, ...libs, "-lm"], {
      cwd: CACHE,
      stdio: "inherit",
    });
  }
  if (!existsSync(mlt) || statSync(mlt).mtimeMs < statSync(mltSource).mtimeMs) {
    console.log("Baue mlt_fast ...");
    execFileSync("gcc", ["-O2", "-I.", "-o", mlt, mltSource, ...libs, "-lm"], {
      cwd: CACHE,
      stdio: "inherit",
    });
  }
  return { full, mlt };
}

async function ensureWic(): Promise<void> {
  await Promise.all([
    download(EALB_URL, join(CACHE, "EALB_wic_v2.txt"), 1_000_000),
    download(PALB_URL, join(CACHE, "PALB_wic_v2.txt"), 1_000_000),
  ]);
}

async function ensureOmni(): Promise<void> {
  mkdirSync(OMNI_DIR, { recursive: true });
  const base = "https://cdaweb.gsfc.nasa.gov/hapi/data?id=OMNI_HRO_5MIN";
  const params = "BY_GSM,BZ_GSM,flow_speed,Vx,proton_density,T,AL_INDEX";
  const ranges: [number, string, string][] = [
    [2000, "2000-04-30T17:00:00Z", "2000-12-31T23:55:00Z"],
    [2001, "2001-01-01T00:00:00Z", "2001-12-31T23:55:00Z"],
    [2002, "2002-01-01T00:00:00Z", "2002-12-31T23:55:00Z"],
  ];
  for (const [year, min, max] of ranges) {
    const path = join(OMNI_DIR, `omni_${year}.csv`);
    if (existsSync(path) && statSync(path).size > 100_000) continue;
    const url = `${base}&time.min=${min}&time.max=${max}&parameters=${params}`;
    console.log(`Lade OMNI ${year} ...`);
    const res = await fetch(url, { signal: AbortSignal.timeout(240_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status} für OMNI ${year}`);
    writeFileSync(path, await res.text());
  }
}

function spawnInternal(task: string): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(
      process.execPath,
      ["--experimental-strip-types", fileURLToPath(import.meta.url)],
      { env: { ...process.env, OVAL_ALL_INTERNAL: task }, stdio: "inherit" },
    );
    child.on("exit", (code) =>
      code === 0 ? resolvePromise() : reject(new Error(`Interner Task ${task} fehlgeschlagen (${code})`)),
    );
    child.on("error", reject);
  });
}

async function internalTask(task: string): Promise<void> {
  if (task.startsWith("lat:")) {
    const year = Number(task.slice(4));
    const { full } = await ensureTools();
    const lines: string[] = [];
    for (const lat of LAT_TABLE_LATS) {
      for (const mlt of MLTS) lines.push(`${year} 7 2 12 0 0 ${lat.toFixed(2)} ${mlt.toFixed(2)}`);
    }
    const args = [
      DIPOLE_POLE.lat.toFixed(9),
      DIPOLE_POLE.lon.toFixed(9),
      CGM_POLE.lat.toFixed(2),
      CGM_POLE.lon.toFixed(2),
    ];
    const out = runTool(full, args, lines.join("\n") + "\n", toolEnv()).trim().split("\n");
    const values: (null | [number, number])[] = [];
    for (const line of out) {
      const p = line.trim().split(/\s+/);
      if (p.length !== 2 || p[0] === "NaN" || p[1] === "NaN") values.push(null);
      else values.push([round2(Number(p[0])), round2(Number(p[1]))]);
    }
    writeFileSync(
      join(CACHE, `cgm_lat_${year}.json`),
      JSON.stringify({ year, lats: LAT_TABLE_LATS, mlts: MLTS, values }),
    );
    console.log(`CGM-Breitentabelle ${year}: ${values.filter((v) => v !== null).length}/${values.length} Punkte`);
    return;
  }
  if (task.startsWith("mlt:")) {
    const [chunkStr, nchunksStr] = task.slice(4).split("/");
    const chunk = Number(chunkStr);
    const nchunks = Number(nchunksStr);
    const { mlt } = await ensureTools();
    const bounds = Array.from({ length: nchunks + 1 }, (_, i) =>
      Math.floor((MLT_TABLE_HOURS * i) / nchunks),
    );
    const h0 = bounds[chunk];
    const h1 = bounds[chunk + 1];
    const NL = MLT_TABLE_LATS.length;
    const lines: string[] = [];
    for (let h = h0; h < h1; h++) {
      const d = new Date(MLT_TABLE_START_MS + h * 3600000);
      const stamp = `${d.getUTCFullYear()} ${d.getUTCMonth() + 1} ${d.getUTCDate()} ${d.getUTCHours()} 0 0`;
      for (const lat of MLT_TABLE_LATS) {
        for (const mltv of MLTS) lines.push(`${stamp} ${lat.toFixed(1)} ${mltv.toFixed(2)}`);
      }
    }
    const args = [
      DIPOLE_POLE.lat.toFixed(9),
      DIPOLE_POLE.lon.toFixed(9),
      CGM_POLE.lat.toFixed(2),
      CGM_POLE.lon.toFixed(2),
    ];
    const out = runTool(mlt, args, lines.join("\n") + "\n", toolEnv()).trim().split("\n");
    const n = (h1 - h0) * NL * 24;
    const buf = Buffer.alloc(n * 4);
    for (let i = 0; i < n; i++) {
      const p = out[i].trim().split(/\s+/);
      const idx = i % (NL * 24);
      const mlt0 = MLTS[idx % 24];
      const cm = Number(p[1]);
      const off = ((cm - mlt0 + 12) % 24 + 24) % 24 - 12;
      buf.writeFloatLE(off, i * 4);
    }
    writeFileSync(join(CACHE, `mlt_part_${chunk}.bin`), buf);
    console.log(`CGM-MLT-Tabelle Teil ${chunk + 1}/${nchunks}: ${n} Punkte`);
    return;
  }
  throw new Error(`Unbekannter interner Task: ${task}`);
}

async function ensureTables(): Promise<void> {
  const latJobs: string[] = [];
  for (const year of LAT_TABLE_YEARS) {
    const path = join(CACHE, `cgm_lat_${year}.json`);
    if (!existsSync(path)) latJobs.push(`lat:${year}`);
  }
  if (latJobs.length > 0) {
    console.log(`Baue CGM-Breitentabellen (${latJobs.length}) ...`);
    await Promise.all(latJobs.map(spawnInternal));
  }
  const mltPath = join(CACHE, "mlt_table.bin");
  const ok = existsSync(mltPath) && statSync(mltPath).size === MLT_TABLE_SIZE * 4;
  if (!ok) {
    console.log("Baue CGM-MLT-Tabelle (4 Teile) ...");
    const parts = Array.from({ length: 4 }, (_, i) => spawnInternal(`mlt:${i}/4`));
    await Promise.all(parts);
    const buffers = [0, 1, 2, 3].map((i) => readFileSync(join(CACHE, `mlt_part_${i}.bin`)));
    writeFileSync(mltPath, Buffer.concat(buffers));
    for (let i = 0; i < 4; i++) {
      try {
        execFileSync("rm", ["-f", join(CACHE, `mlt_part_${i}.bin`)]);
      } catch {
        // ignore
      }
    }
  }
}

// ---------------------------------------------------------------------------
// AACGM -> CGM approximation tables
// ---------------------------------------------------------------------------
type LatTable = { lats: number[]; values: (null | [number, number])[]; lat: Float64Array };
const latTables: Record<number, LatTable> = {};
let mltTable: Float32Array | null = null;

function loadLatTables(): void {
  for (const year of LAT_TABLE_YEARS) {
    const raw = JSON.parse(readFileSync(join(CACHE, `cgm_lat_${year}.json`), "utf8")) as {
      lats: number[];
      values: (null | [number, number])[];
    };
    const lat = new Float64Array(raw.lats.length * 24);
    raw.values.forEach((v, i) => {
      lat[i] = v ? v[0] : NaN;
    });
    latTables[year] = { lats: raw.lats, values: raw.values, lat };
  }
}

function loadMltTable(): void {
  const buf = readFileSync(join(CACHE, "mlt_table.bin"));
  const ab = new ArrayBuffer(buf.length);
  new Uint8Array(ab).set(buf);
  mltTable = new Float32Array(ab);
}

function approxCgmLat(tMs: number, aacgmLat: number, bin: number): number {
  const year = new Date(tMs).getUTCFullYear();
  const table = latTables[year];
  if (!table) return NaN;
  const n = table.lats.length;
  const x = (aacgmLat - table.lats[0]) / 0.5;
  let i0: number;
  let frac: number;
  if (x <= 0) {
    i0 = 0;
    frac = 0;
  } else if (x >= n - 1) {
    i0 = n - 1;
    frac = 0;
  } else {
    i0 = Math.floor(x);
    frac = x - i0;
  }
  const a = table.lat[i0 * 24 + bin];
  if (frac === 0) return a;
  const b = table.lat[(i0 + 1) * 24 + bin];
  if (!Number.isFinite(a)) return b;
  if (!Number.isFinite(b)) return a;
  return a + (b - a) * frac;
}

function approxCgmMlt(tMs: number, aacgmLat: number, bin: number): number {
  if (!mltTable) return NaN;
  const NL = MLT_TABLE_LATS.length;
  const hrel = (tMs - MLT_TABLE_START_MS) / 3600000;
  if (hrel < 0 || hrel >= MLT_TABLE_HOURS - 1) return NaN;
  const h0 = Math.floor(hrel);
  const hfrac = hrel - h0;
  let li: number;
  let lfrac: number;
  if (aacgmLat <= MLT_TABLE_LATS[0]) {
    li = 0;
    lfrac = 0;
  } else if (aacgmLat >= MLT_TABLE_LATS[NL - 1]) {
    li = NL - 1;
    lfrac = 0;
  } else {
    li = 0;
    while (li < NL - 2 && aacgmLat > MLT_TABLE_LATS[li + 1]) li++;
    lfrac = (aacgmLat - MLT_TABLE_LATS[li]) / (MLT_TABLE_LATS[li + 1] - MLT_TABLE_LATS[li]);
  }
  const offAt = (h: number): number => {
    const idx = (h * NL + li) * 24 + bin;
    const a = mltTable![idx];
    if (lfrac === 0) return a;
    const b = mltTable![idx + 24];
    return a + (b - a) * lfrac;
  };
  const o0 = offAt(h0);
  const o = o0 + (offAt(h0 + 1) - o0) * hfrac;
  return (((MLTS[bin] + o) % 24) + 24) % 24;
}

/** Check the approximation against the exact 7-day table (if present). */
function validateApprox(): Record<string, unknown> | null {
  if (!existsSync(EXACT_TABLE)) return null;
  const exact = JSON.parse(readFileSync(EXACT_TABLE, "utf8")) as {
    table: Record<string, Record<string, { e?: [number, number]; p?: [number, number] }>>;
  };
  const neededTimes = new Set<number>();
  for (const key of Object.keys(exact.table)) neededTimes.add(Number(key));

  // validateApprox is synchronous; use a blocking read for simplicity.
  const readSync = (path: string, other: Map<number, number[]>) => {
    const lines = readFileSync(path, "utf8").split(/\r?\n/);
    for (const line of lines) {
      if (!line || line.startsWith("#")) continue;
      const p = line.trim().split(/\s+/);
      if (p.length < 26) continue;
      const year = Number(p[0]);
      const t = Date.UTC(year, 0, 1) + Number(p[1]) * 1000;
      if (!neededTimes.has(t)) continue;
      other.set(t, p.slice(2, 26).map(Number));
    }
  };
  const ealb = new Map<number, number[]>();
  const palb = new Map<number, number[]>();
  loadLatTables();
  loadMltTable();
  readSync(join(CACHE, "EALB_wic_v2.txt"), ealb);
  readSync(join(CACHE, "PALB_wic_v2.txt"), palb);

  const latErr: number[] = [];
  const mltErr: number[] = [];
  let n = 0;
  let missing = 0;
  for (const [tKey, bins] of Object.entries(exact.table)) {
    const t = Number(tKey);
    for (const [binKey, obj] of Object.entries(bins)) {
      const bin = Number(binKey);
      for (const kind of ["e", "p"] as const) {
        const point = obj[kind];
        if (!point) continue;
        const lat = kind === "e" ? ealb.get(t)?.[bin] : palb.get(t)?.[bin];
        if (lat === undefined) continue;
        const la = approxCgmLat(t, lat, bin);
        const ml = approxCgmMlt(t, lat, bin);
        if (!Number.isFinite(la) || !Number.isFinite(ml)) {
          missing++;
          continue;
        }
        n++;
        latErr.push(Math.abs(la - point[0]));
        const dm = Math.abs(ml - point[1]);
        mltErr.push(Math.min(dm, 24 - dm));
      }
    }
  }
  const sortedLat = [...latErr].sort((a, b) => a - b);
  const sortedMlt = [...mltErr].sort((a, b) => a - b);
  const q = (arr: number[], p: number) => (arr.length ? arr[Math.min(arr.length - 1, Math.floor(arr.length * p))] : null);
  return {
    reference: "public/data/validation-oval-satellite-cgm.json (exact conversion of the 7-day study)",
    points: n,
    missing,
    cgmLatDeg: {
      meanAbs: round4(mean(latErr)),
      p99Abs: round4(q(sortedLat, 0.99) ?? NaN),
      maxAbs: round4(Math.max(...latErr)),
    },
    cgmMltHours: {
      meanAbs: round4(mean(mltErr)),
      p99Abs: round4(q(sortedMlt, 0.99) ?? NaN),
      maxAbs: round4(Math.max(...mltErr)),
    },
  };
}

function round4(x: number): number {
  return Math.round(x * 10000) / 10000;
}

// ---------------------------------------------------------------------------
// WIC and OMNI parsing
// ---------------------------------------------------------------------------
function isoDay(t: number): string {
  return new Date(t).toISOString().slice(0, 10);
}

async function listWicDays(): Promise<string[]> {
  const days = new Set<string>();
  const rl = createInterface({
    input: createReadStream(join(CACHE, "EALB_wic_v2.txt")),
    crlfDelay: Infinity,
  });
  for await (const line of rl) {
    if (!line || line.startsWith("#")) continue;
    const p = line.trim().split(/\s+/, 2);
    if (p.length < 2) continue;
    const year = Number(p[0]);
    const sec = Number(p[1]);
    if (!Number.isFinite(year) || !Number.isFinite(sec)) continue;
    days.add(isoDay(Date.UTC(year, 0, 1) + sec * 1000));
  }
  rl.close();
  const all = Array.from(days).sort();
  return DAYS_FILTER ? all.filter((d) => DAYS_FILTER!.has(d)) : all;
}

async function readWicForDays(
  path: string,
  daySet: Set<string>,
): Promise<{ rows: Map<number, number[]>; rowsPerDay: Map<string, number> }> {
  const rows = new Map<number, number[]>();
  const rowsPerDay = new Map<string, number>();
  const rl = createInterface({ input: createReadStream(path), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line || line.startsWith("#")) continue;
    const p = line.trim().split(/\s+/);
    if (p.length < 26) continue;
    const year = Number(p[0]);
    const t = Date.UTC(year, 0, 1) + Number(p[1]) * 1000;
    const day = isoDay(t);
    if (!daySet.has(day)) continue;
    rows.set(t, p.slice(2, 26).map(Number));
    rowsPerDay.set(day, (rowsPerDay.get(day) ?? 0) + 1);
  }
  return { rows, rowsPerDay };
}

type OmniRow = { t: number; by: number; bz: number; v: number; al: number };

function parseOmniValue(text: string): number {
  if (text === "" || text === undefined) return NaN;
  const v = Number(text);
  return Number.isFinite(v) && v > -9000 && v < 9000 ? v : NaN;
}

function loadOmni(): OmniRow[] {
  const rows: OmniRow[] = [];
  for (const year of [2000, 2001, 2002]) {
    const path = join(OMNI_DIR, `omni_${year}.csv`);
    const lines = readFileSync(path, "utf8").trim().split(/\r?\n/);
    for (const line of lines) {
      const p = line.split(",");
      if (p.length < 8) continue;
      const t = Date.parse(p[0]);
      if (!Number.isFinite(t)) continue;
      rows.push({
        t,
        by: parseOmniValue(p[1]),
        bz: parseOmniValue(p[2]),
        v: parseOmniValue(p[3]),
        al: parseOmniValue(p[7]),
      });
    }
  }
  rows.sort((a, b) => a.t - b.t);
  return rows;
}

function fillLinear(values: number[]): number[] {
  const out = values.map((x) => (Number.isFinite(x) ? x : NaN));
  let prev = -1;
  for (let i = 0; i < out.length; i++) {
    if (Number.isFinite(out[i])) {
      if (prev >= 0 && i - prev > 1) {
        for (let j = prev + 1; j < i; j++) {
          out[j] = out[prev] + ((out[i] - out[prev]) * (j - prev)) / (i - prev);
        }
      }
      prev = i;
    }
  }
  for (let i = 0; i < out.length; i++) if (!Number.isFinite(out[i]) && prev >= 0) out[i] = out[prev];
  const first = out.find((x) => Number.isFinite(x));
  for (let i = 0; i < out.length; i++) if (!Number.isFinite(out[i])) out[i] = first ?? 0;
  return out;
}

// ---------------------------------------------------------------------------
// Stats accumulators (mergeable across shards)
// ---------------------------------------------------------------------------
const HIST_MIN = -40;
const HIST_BIN = 0.02;
const HIST_BINS = 4000;

type AccJSON = [number, number, number, number, number, number, string]; // n,sum,sumAbs,sumSq,min,max,hist b64

class Acc {
  n = 0;
  sum = 0;
  sumAbs = 0;
  sumSq = 0;
  min = Infinity;
  max = -Infinity;
  hist = new Int32Array(HIST_BINS);

  add(x: number): void {
    this.n++;
    this.sum += x;
    this.sumAbs += Math.abs(x);
    this.sumSq += x * x;
    if (x < this.min) this.min = x;
    if (x > this.max) this.max = x;
    let idx = Math.floor((x - HIST_MIN) / HIST_BIN);
    if (idx < 0) idx = 0;
    if (idx >= HIST_BINS) idx = HIST_BINS - 1;
    this.hist[idx]++;
  }

  merge(json: AccJSON): void {
    this.n += json[0];
    this.sum += json[1];
    this.sumAbs += json[2];
    this.sumSq += json[3];
    if (json[4] < this.min) this.min = json[4];
    if (json[5] > this.max) this.max = json[5];
    const buf = Buffer.from(json[6], "base64");
    const ab = new ArrayBuffer(buf.length);
    new Uint8Array(ab).set(buf);
    const hist = new Int32Array(ab);
    for (let i = 0; i < HIST_BINS; i++) this.hist[i] += hist[i];
  }

  toJSON(): AccJSON {
    const b64 = Buffer.from(this.hist.buffer, this.hist.byteOffset, this.hist.byteLength).toString("base64");
    return [this.n, this.sum, this.sumAbs, this.sumSq, this.min, this.max, b64];
  }

  quantile(q: number): number | null {
    if (this.n === 0) return null;
    const target = Math.max(1, Math.ceil(q * this.n));
    let cum = 0;
    for (let i = 0; i < HIST_BINS; i++) {
      cum += this.hist[i];
      if (cum >= target) return round2(HIST_MIN + (i + 0.5) * HIST_BIN);
    }
    return this.max;
  }

  summary(): {
    n: number;
    bias: number;
    mae: number;
    rmse: number;
    std: number;
    median: number | null;
    min: number;
    max: number;
  } | null {
    if (this.n === 0) return null;
    const m = this.sum / this.n;
    const variance = this.n > 1 ? Math.max(0, (this.sumSq - this.n * m * m) / (this.n - 1)) : 0;
    const q50 = this.quantile(0.5);
    return {
      n: this.n,
      bias: round1(m),
      mae: round1(this.sumAbs / this.n),
      rmse: round1(Math.sqrt(this.sumSq / this.n)),
      std: round1(Math.sqrt(variance)),
      median: q50 === null ? null : round1(q50),
      min: round1(this.min),
      max: round1(this.max),
    };
  }
}

type SimpleSum = { n: number; sum: number };
type SimpleJSON = [number, number];

function addSimple(s: SimpleSum, x: number): void {
  s.n++;
  s.sum += x;
}
function mergeSimple(s: SimpleSum, j: SimpleJSON): void {
  s.n += j[0];
  s.sum += j[1];
}
function simpleMean(s: SimpleSum): number | null {
  return s.n ? round1(s.sum / s.n) : null;
}

type CoordAcc = {
  eq: Acc;
  pole: Acc;
  width: Acc;
  diffuse: Acc;
  diffuseWidth: Acc;
  satEq: SimpleSum;
  satPole: SimpleSum;
  satWidth: SimpleSum;
  modEq: SimpleSum;
  modPole: SimpleSum;
  modWidth: SimpleSum;
  modDiffuse: SimpleSum;
  modDiffuseWidth: SimpleSum;
};
type CoordJSON = {
  eq: AccJSON;
  pole: AccJSON;
  width: AccJSON;
  diffuse: AccJSON;
  diffuseWidth: AccJSON;
  satEq: SimpleJSON;
  satPole: SimpleJSON;
  satWidth: SimpleJSON;
  modEq: SimpleJSON;
  modPole: SimpleJSON;
  modWidth: SimpleJSON;
  modDiffuse: SimpleJSON;
  modDiffuseWidth: SimpleJSON;
};

function newCoord(): CoordAcc {
  return {
    eq: new Acc(),
    pole: new Acc(),
    width: new Acc(),
    diffuse: new Acc(),
    diffuseWidth: new Acc(),
    satEq: { n: 0, sum: 0 },
    satPole: { n: 0, sum: 0 },
    satWidth: { n: 0, sum: 0 },
    modEq: { n: 0, sum: 0 },
    modPole: { n: 0, sum: 0 },
    modWidth: { n: 0, sum: 0 },
    modDiffuse: { n: 0, sum: 0 },
    modDiffuseWidth: { n: 0, sum: 0 },
  };
}

type GroupAcc = {
  rowCount: number;
  obsAlSum: number;
  modelAlSum: number;
  clampedCount: number;
  cgm: CoordAcc;
  aacgm: CoordAcc;
};
type GroupJSON = {
  rowCount: number;
  obsAlSum: number;
  modelAlSum: number;
  clampedCount: number;
  cgm: CoordJSON;
  aacgm: CoordJSON;
};

function newGroup(): GroupAcc {
  return { rowCount: 0, obsAlSum: 0, modelAlSum: 0, clampedCount: 0, cgm: newCoord(), aacgm: newCoord() };
}

function serializeCoord(c: CoordAcc): CoordJSON {
  return {
    eq: c.eq.toJSON(),
    pole: c.pole.toJSON(),
    width: c.width.toJSON(),
    diffuse: c.diffuse.toJSON(),
    diffuseWidth: c.diffuseWidth.toJSON(),
    satEq: [c.satEq.n, c.satEq.sum],
    satPole: [c.satPole.n, c.satPole.sum],
    satWidth: [c.satWidth.n, c.satWidth.sum],
    modEq: [c.modEq.n, c.modEq.sum],
    modPole: [c.modPole.n, c.modPole.sum],
    modWidth: [c.modWidth.n, c.modWidth.sum],
    modDiffuse: [c.modDiffuse.n, c.modDiffuse.sum],
    modDiffuseWidth: [c.modDiffuseWidth.n, c.modDiffuseWidth.sum],
  };
}

function deserializeCoordInto(c: CoordAcc, j: CoordJSON): void {
  c.eq.merge(j.eq);
  c.pole.merge(j.pole);
  c.width.merge(j.width);
  c.diffuse.merge(j.diffuse);
  c.diffuseWidth.merge(j.diffuseWidth);
  mergeSimple(c.satEq, j.satEq);
  mergeSimple(c.satPole, j.satPole);
  mergeSimple(c.satWidth, j.satWidth);
  mergeSimple(c.modEq, j.modEq);
  mergeSimple(c.modPole, j.modPole);
  mergeSimple(c.modWidth, j.modWidth);
  mergeSimple(c.modDiffuse, j.modDiffuse);
  mergeSimple(c.modDiffuseWidth, j.modDiffuseWidth);
}

function serializeGroup(g: GroupAcc): GroupJSON {
  return {
    rowCount: g.rowCount,
    obsAlSum: g.obsAlSum,
    modelAlSum: g.modelAlSum,
    clampedCount: g.clampedCount,
    cgm: serializeCoord(g.cgm),
    aacgm: serializeCoord(g.aacgm),
  };
}

function mergeGroup(g: GroupAcc, j: GroupJSON): void {
  g.rowCount += j.rowCount;
  g.obsAlSum += j.obsAlSum;
  g.modelAlSum += j.modelAlSum;
  g.clampedCount += j.clampedCount;
  deserializeCoordInto(g.cgm, j.cgm);
  deserializeCoordInto(g.aacgm, j.aacgm);
}

// Low-memory histogram for the AACGM baseline: reuse the same Acc class.
function coordSummary(c: CoordAcc): Record<string, unknown> {
  return {
    nSectors: c.eq.n,
    equatorward: c.eq.summary(),
    poleward: c.pole.summary(),
    width: c.width.summary(),
    diffuseBoundary: c.diffuse.summary(),
    widthVsDiffuse: c.diffuseWidth.summary(),
    meanSatellite: {
      equatorwardLat: simpleMean(c.satEq),
      polewardLat: simpleMean(c.satPole),
      width: simpleMean(c.satWidth),
    },
    meanModel: {
      equatorwardLat: simpleMean(c.modEq),
      polewardLat: simpleMean(c.modPole),
      width: simpleMean(c.modWidth),
      diffuseLat: simpleMean(c.modDiffuse),
      diffuseWidth: simpleMean(c.modDiffuseWidth),
    },
  };
}

function groupSummary(g: GroupAcc, label?: string): Record<string, unknown> {
  return {
    ...(label ? { label } : {}),
    ...(g.rowCount
      ? {
          times: g.rowCount,
          observedAlMean: round1(g.obsAlSum / g.rowCount),
          modelAlMean: round1(g.modelAlSum / g.rowCount),
          clampedTimes: g.clampedCount,
        }
      : {}),
    ...coordSummary(g.cgm),
  };
}

function diffuseSummary(g: GroupAcc, label?: string): Record<string, unknown> {
  const eq = g.cgm.eq.summary();
  const di = g.cgm.diffuse.summary();
  return {
    ...(label ? { label } : {}),
    nSectors: g.cgm.eq.n,
    equatorward: eq,
    diffuse: di,
    biasReduction: eq && di ? round1(Math.abs(eq.bias) - Math.abs(di.bias)) : null,
    maeReduction: eq && di ? round1(eq.mae - di.mae) : null,
  };
}

// Simple stats for AL comparison and per-day rows.
type SimpleStats = { n: number; sum: number; sumAbs: number; sumSq: number; min: number; max: number };
function newSimple(): SimpleStats {
  return { n: 0, sum: 0, sumAbs: 0, sumSq: 0, min: Infinity, max: -Infinity };
}
function addStat(s: SimpleStats, x: number): void {
  s.n++;
  s.sum += x;
  s.sumAbs += Math.abs(x);
  s.sumSq += x * x;
  if (x < s.min) s.min = x;
  if (x > s.max) s.max = x;
}
function mergeStat(s: SimpleStats, j: SimpleStats): void {
  s.n += j.n;
  s.sum += j.sum;
  s.sumAbs += j.sumAbs;
  s.sumSq += j.sumSq;
  s.min = Math.min(s.min, j.min);
  s.max = Math.max(s.max, j.max);
}
function summarizeStat(s: SimpleStats): Record<string, number | null> | null {
  if (s.n === 0) return null;
  const m = s.sum / s.n;
  return {
    n: s.n,
    bias: round1(m),
    mae: round1(s.sumAbs / s.n),
    rmse: round1(Math.sqrt(s.sumSq / s.n)),
    min: round1(s.min),
    max: round1(s.max),
  };
}

// ---------------------------------------------------------------------------
// Model helpers
// ---------------------------------------------------------------------------
type OvalModel = NonNullable<ReturnType<typeof predictAuroralOval>>;
type ModelAt = (mlt: number) => { eq: number; pole: number; diffuse: number };

function interpOval(values: number[], mlt: number): number {
  const x = ((mlt % 24) + 24) % 24;
  const f = x / OVAL_MLT_STEP_HOURS;
  const i0 = Math.floor(f);
  const i1 = Math.min(values.length - 1, i0 + 1);
  const w = f - i0;
  return values[i0] * (1 - w) + values[i1] * w;
}

function interpolatedOval(oval: OvalModel): ModelAt {
  return (mlt) => ({
    eq: interpOval(oval.equatorwardLat, mlt),
    pole: interpOval(oval.polewardLat, mlt),
    diffuse: interpOval(oval.diffuseLat, mlt),
  });
}

function gridOval(oval: OvalModel): ModelAt {
  const n = oval.equatorwardLat.length;
  return (mlt) => {
    const i = Math.round(mlt / OVAL_MLT_STEP_HOURS) % n;
    return {
      eq: oval.equatorwardLat[i],
      pole: oval.polewardLat[i],
      diffuse: oval.diffuseLat[i],
    };
  };
}

function meanMlt(a: number, b: number): number {
  const rad = Math.PI / 12;
  const h = Math.atan2(Math.sin(a * rad) + Math.sin(b * rad), Math.cos(a * rad) + Math.cos(b * rad)) / rad;
  return (h + 24) % 24;
}

// ---------------------------------------------------------------------------
// Worker: process a shard of days
// ---------------------------------------------------------------------------
type PartResult = {
  dayCount: number;
  counts: {
    satelliteDays: number;
    satelliteRows: number;
    evaluatedRows: number;
    excludedNoSpinup: number;
    excludedNoModel: number;
    excludedNoBoundary: number;
    excludedNoCgm: number;
    excludedNoAl: number;
    sectorPairs: number;
    clampedTimes: number;
    maxTimeOffsetMin: number;
  };
  groups: Record<string, GroupJSON>;
  al: {
    overall: { observed: SimpleStats; model: SimpleStats; diff: SimpleStats };
    byActivity: { times: number; observed: SimpleStatJSON; model: SimpleStatJSON; diff: SimpleStatJSON }[];
  };
  perDay: Record<string, unknown>[];
};
type SimpleStatJSON = { n: number; sum: number; sumAbs: number; sumSq: number; min: number; max: number };

function statToJSON(s: SimpleStats): SimpleStatJSON {
  return { n: s.n, sum: s.sum, sumAbs: s.sumAbs, sumSq: s.sumSq, min: s.n ? s.min : 0, max: s.n ? s.max : 0 };
}

async function runShard(shardIndex: number, shardCount: number, days: string[]): Promise<void> {
  loadLatTables();
  loadMltTable();
  const myDays = days.filter((_, i) => i % shardCount === shardIndex);
  const daySet = new Set(myDays);
  const started = Date.now();

  const ealbRes = await readWicForDays(join(CACHE, "EALB_wic_v2.txt"), daySet);
  const palbRes = await readWicForDays(join(CACHE, "PALB_wic_v2.txt"), daySet);
  const omni = loadOmni();

  const groups = new Map<string, GroupAcc>();
  const getGroup = (key: string): GroupAcc => {
    let g = groups.get(key);
    if (!g) {
      g = newGroup();
      groups.set(key, g);
    }
    return g;
  };

  const counts = {
    satelliteDays: myDays.length,
    satelliteRows: 0,
    evaluatedRows: 0,
    excludedNoSpinup: 0,
    excludedNoModel: 0,
    excludedNoBoundary: 0,
    excludedNoCgm: 0,
    excludedNoAl: 0,
    sectorPairs: 0,
    clampedTimes: 0,
    maxTimeOffsetMin: 0,
  };
  const alOverall = { observed: newSimple(), model: newSimple(), diff: newSimple() };
  const alByActivity = [
    { times: 0, observed: newSimple(), model: newSimple(), diff: newSimple() },
    { times: 0, observed: newSimple(), model: newSimple(), diff: newSimple() },
  ];
  const perDay: Record<string, unknown>[] = [];

  const addSector = (g: GroupAcc, coord: CoordAcc, m: {
    eqDiff: number;
    poleDiff: number;
    widthDiff: number;
    diffuseDiff: number;
    diffuseWidthDiff: number;
    satEq: number;
    satPole: number;
    satWidth: number;
    modEq: number;
    modPole: number;
    modWidth: number;
    modDiffuse: number;
    modDiffuseWidth: number;
  }) => {
    coord.eq.add(m.eqDiff);
    coord.pole.add(m.poleDiff);
    coord.width.add(m.widthDiff);
    coord.diffuse.add(m.diffuseDiff);
    coord.diffuseWidth.add(m.diffuseWidthDiff);
    addSimple(coord.satEq, m.satEq);
    addSimple(coord.satPole, m.satPole);
    addSimple(coord.satWidth, m.satWidth);
    addSimple(coord.modEq, m.modEq);
    addSimple(coord.modPole, m.modPole);
    addSimple(coord.modWidth, m.modWidth);
    addSimple(coord.modDiffuse, m.modDiffuse);
    addSimple(coord.modDiffuseWidth, m.modDiffuseWidth);
  };

  for (const day of myDays) {
    const dayStart = Date.parse(`${day}T00:00:00Z`);
    const windowStart = dayStart - SPINUP_HOURS * 3600000;
    const windowEnd = dayStart + 24 * 3600000;
    const slice = omni.filter((r) => r.t >= windowStart && r.t < windowEnd);
    const times = slice.map((r) => r.t);
    const by = fillLinear(slice.map((r) => r.by));
    const bz = fillLinear(slice.map((r) => r.bz));
    const v = fillLinear(slice.map((r) => r.v));
    const al = slice.map((r) => r.al);

    // Satellite times on this day present in both boundary files.
    const satTimes: number[] = [];
    for (const t of ealbRes.rows.keys()) {
      if (isoDay(t) === day && palbRes.rows.has(t)) satTimes.push(t);
    }
    satTimes.sort((a, b) => a - b);
    counts.satelliteRows += satTimes.length;

    type ModelState = { modelAl: number; clamped: boolean; oval: OvalModel };
    const modelCache = new Map<number, ModelState | null>();
    const modelAt = (index: number): ModelState | null => {
      if (modelCache.has(index)) return modelCache.get(index)!;
      if (index - SPINUP_STEPS < 0) {
        modelCache.set(index, null);
        return null;
      }
      const samples = [];
      for (let i = index - SPINUP_STEPS; i <= index; i++) {
        samples.push({ t: times[i], by: by[i], bz: bz[i], v: v[i] });
      }
      const sim = simulateWindmi(samples, { dtSeconds: 5, lambdaAL: 3275 });
      const modelAl = sim.alModel[sim.alModel.length - 1];
      const oval = predictAuroralOval(modelAl);
      const state = oval && Number.isFinite(modelAl)
        ? { modelAl: round1(modelAl), clamped: oval.clamped, oval }
        : null;
      modelCache.set(index, state);
      return state;
    };

    const dayStats = {
      day,
      satelliteRows: satTimes.length,
      evaluatedRows: 0,
      sectors: 0,
      observedAlSum: 0,
      modelAlSum: 0,
      observedAl: newSimple(),
      modelAl: newSimple(),
      eq: newSimple(),
      pole: newSimple(),
      width: newSimple(),
      diffuse: newSimple(),
    };

    let nextOmni = 0;
    for (const t of satTimes) {
      while (nextOmni + 1 < times.length && times[nextOmni + 1] <= t) nextOmni++;
      const omniTime = times[nextOmni];
      if (t - omniTime > 6 * 60 * 1000 || nextOmni < SPINUP_STEPS) {
        counts.excludedNoSpinup++;
        continue;
      }
      const observedAl = al[nextOmni];
      if (!Number.isFinite(observedAl)) {
        counts.excludedNoAl++;
        continue;
      }
      const m = modelAt(nextOmni);
      if (!m) {
        counts.excludedNoModel++;
        continue;
      }
      counts.maxTimeOffsetMin = Math.max(counts.maxTimeOffsetMin, (t - omniTime) / 60000);
      const cgmModel = interpolatedOval(m.oval);
      const aacgmModel = gridOval(m.oval);
      const eLats = ealbRes.rows.get(t)!;
      const pLats = palbRes.rows.get(t)!;
      let rowSectors = 0;
      for (let bin = 0; bin < 24; bin++) {
        const e = eLats[bin];
        const p = pLats[bin];
        if (!(e > 0 && p > 0 && p > e)) continue;
        // --- CGM (approximation) ---
        const eCgmLat = approxCgmLat(t, e, bin);
        const eCgmMlt = approxCgmMlt(t, e, bin);
        const pCgmLat = approxCgmLat(t, p, bin);
        const pCgmMlt = approxCgmMlt(t, p, bin);
        if (
          !Number.isFinite(eCgmLat) ||
          !Number.isFinite(eCgmMlt) ||
          !Number.isFinite(pCgmLat) ||
          !Number.isFinite(pCgmMlt)
        ) {
          counts.excludedNoCgm++;
          continue;
        }
        rowSectors++;
        const mEq = cgmModel(eCgmMlt);
        const mPole = cgmModel(pCgmMlt);
        const mAvg = cgmModel(meanMlt(eCgmMlt, pCgmMlt));
        const satWidth = pCgmLat - eCgmLat;
        const eqDiff = round2(eCgmLat - mEq.eq);
        const poleDiff = round2(pCgmLat - mPole.pole);
        const widthDiff = round2(satWidth - (mAvg.pole - mAvg.eq));
        const diffuseDiff = round2(eCgmLat - mEq.diffuse);
        const diffuseWidthDiff = round2(satWidth - (mAvg.pole - mAvg.diffuse));

        // --- AACGM baseline (model at the AACGM MLT bin centre) ---
        const mltBin = MLTS[bin];
        const aEq = aacgmModel(mltBin);
        const satWidthA = p - e;
        const aEqDiff = round2(e - aEq.eq);
        const aPoleDiff = round2(p - aEq.pole);
        const aWidthDiff = round2(satWidthA - (aEq.pole - aEq.eq));
        const aDiffuseDiff = round2(e - aEq.diffuse);
        const aDiffuseWidthDiff = round2(satWidthA - (aEq.pole - aEq.diffuse));

        const sectorIdx = Math.floor(mltBin / 6);
        const year = day.slice(0, 4);
        const month = day.slice(0, 7);
        const activityIdx = observedAl <= -100 ? 0 : 1;
        const keys = [
          "overall",
          `activity:${activityIdx}`,
          `sector:${sectorIdx}`,
          `year:${year}`,
          `month:${month}`,
        ];
        const mCgm = {
          eqDiff,
          poleDiff,
          widthDiff,
          diffuseDiff,
          diffuseWidthDiff,
          satEq: eCgmLat,
          satPole: pCgmLat,
          satWidth,
          modEq: mEq.eq,
          modPole: mPole.pole,
          modWidth: mAvg.pole - mAvg.eq,
          modDiffuse: mEq.diffuse,
          modDiffuseWidth: mAvg.pole - mAvg.diffuse,
        };
        const mAacgm = {
          eqDiff: aEqDiff,
          poleDiff: aPoleDiff,
          widthDiff: aWidthDiff,
          diffuseDiff: aDiffuseDiff,
          diffuseWidthDiff: aDiffuseWidthDiff,
          satEq: e,
          satPole: p,
          satWidth: satWidthA,
          modEq: aEq.eq,
          modPole: aEq.pole,
          modWidth: aEq.pole - aEq.eq,
          modDiffuse: aEq.diffuse,
          modDiffuseWidth: aEq.pole - aEq.diffuse,
        };
        for (const key of keys) {
          const g = getGroup(key);
          addSector(g, g.cgm, mCgm);
          addSector(g, g.aacgm, mAacgm);
        }
        counts.sectorPairs++;
        addStat(dayStats.eq, eqDiff);
        addStat(dayStats.pole, poleDiff);
        addStat(dayStats.width, widthDiff);
        addStat(dayStats.diffuse, diffuseDiff);
      }
      if (rowSectors === 0) {
        counts.excludedNoBoundary++;
        continue;
      }
      counts.evaluatedRows++;
      if (m.clamped) counts.clampedTimes++;
      dayStats.evaluatedRows++;
      dayStats.sectors += rowSectors;
      dayStats.observedAlSum += observedAl;
      dayStats.modelAlSum += m.modelAl;
      addStat(dayStats.observedAl, observedAl);
      addStat(dayStats.modelAl, m.modelAl);
      const activityIdx = observedAl <= -100 ? 0 : 1;
      addStat(alOverall.observed, observedAl);
      addStat(alOverall.model, m.modelAl);
      addStat(alOverall.diff, m.modelAl - observedAl);
      alByActivity[activityIdx].times++;
      addStat(alByActivity[activityIdx].observed, observedAl);
      addStat(alByActivity[activityIdx].model, m.modelAl);
      addStat(alByActivity[activityIdx].diff, m.modelAl - observedAl);
      for (const key of ["overall", `activity:${activityIdx}`, `year:${day.slice(0, 4)}`, `month:${day.slice(0, 7)}`]) {
        const g = getGroup(key);
        g.rowCount++;
        g.obsAlSum += observedAl;
        g.modelAlSum += m.modelAl;
        if (m.clamped) g.clampedCount++;
      }
    }

    perDay.push({
      day,
      satelliteRows: dayStats.satelliteRows,
      evaluatedRows: dayStats.evaluatedRows,
      sectors: dayStats.sectors,
      observedAlMean: dayStats.evaluatedRows ? round1(dayStats.observedAlSum / dayStats.evaluatedRows) : null,
      modelAlMean: dayStats.evaluatedRows ? round1(dayStats.modelAlSum / dayStats.evaluatedRows) : null,
      equatorward: summarizeStat(dayStats.eq),
      poleward: summarizeStat(dayStats.pole),
      width: summarizeStat(dayStats.width),
      diffuseBoundary: summarizeStat(dayStats.diffuse),
    });
  }

  const groupsJSON: Record<string, GroupJSON> = {};
  for (const [key, g] of groups) groupsJSON[key] = serializeGroup(g);

  const part: PartResult = {
    dayCount: myDays.length,
    counts,
    groups: groupsJSON,
    al: {
      overall: {
        observed: statToJSON(alOverall.observed),
        model: statToJSON(alOverall.model),
        diff: statToJSON(alOverall.diff),
      },
      byActivity: alByActivity.map((a) => ({
        times: a.times,
        observed: statToJSON(a.observed),
        model: statToJSON(a.model),
        diff: statToJSON(a.diff),
      })),
    },
    perDay,
  };
  mkdirSync(PARTS_DIR, { recursive: true });
  writeFileSync(join(PARTS_DIR, `part_${shardIndex}.json`), JSON.stringify(part));
  console.log(
    `[Shard ${shardIndex + 1}/${shardCount}] ${myDays.length} Tage, ${counts.evaluatedRows} Zeilen, ${counts.sectorPairs} Sektoren, ${Math.round((Date.now() - started) / 1000)} s`,
  );
}

// ---------------------------------------------------------------------------
// Merge shards and write final JSON
// ---------------------------------------------------------------------------
function statFromJSON(j: SimpleStatJSON): SimpleStats {
  return { n: j.n, sum: j.sum, sumAbs: j.sumAbs, sumSq: j.sumSq, min: j.n ? j.min : Infinity, max: j.n ? j.max : -Infinity };
}

function mergeAndWrite(
  parts: PartResult[],
  days: string[],
  satelliteDays: number,
  approxValidation: Record<string, unknown> | null,
  elapsedSeconds: number,
): void {
  const groups = new Map<string, GroupAcc>();
  const counts = {
    satelliteDays,
    satelliteRows: 0,
    evaluatedRows: 0,
    excludedNoSpinup: 0,
    excludedNoModel: 0,
    excludedNoBoundary: 0,
    excludedNoCgm: 0,
    excludedNoAl: 0,
    sectorPairs: 0,
    clampedTimes: 0,
    maxTimeOffsetMin: 0,
  };
  const alOverall = { observed: newSimple(), model: newSimple(), diff: newSimple() };
  const alByActivity = [
    { times: 0, observed: newSimple(), model: newSimple(), diff: newSimple() },
    { times: 0, observed: newSimple(), model: newSimple(), diff: newSimple() },
  ];
  const perDay: Record<string, unknown>[] = [];
  for (const part of parts) {
    const c = part.counts;
    counts.satelliteRows += c.satelliteRows;
    counts.evaluatedRows += c.evaluatedRows;
    counts.excludedNoSpinup += c.excludedNoSpinup;
    counts.excludedNoModel += c.excludedNoModel;
    counts.excludedNoBoundary += c.excludedNoBoundary;
    counts.excludedNoCgm += c.excludedNoCgm;
    counts.excludedNoAl += c.excludedNoAl;
    counts.sectorPairs += c.sectorPairs;
    counts.clampedTimes += c.clampedTimes;
    counts.maxTimeOffsetMin = Math.max(counts.maxTimeOffsetMin, c.maxTimeOffsetMin);
    for (const [key, j] of Object.entries(part.groups)) {
      let g = groups.get(key);
      if (!g) {
        g = newGroup();
        groups.set(key, g);
      }
      mergeGroup(g, j);
    }
    mergeStat(alOverall.observed, statFromJSON(part.al.overall.observed));
    mergeStat(alOverall.model, statFromJSON(part.al.overall.model));
    mergeStat(alOverall.diff, statFromJSON(part.al.overall.diff));
    part.al.byActivity.forEach((a, i) => {
      alByActivity[i].times += a.times;
      mergeStat(alByActivity[i].observed, statFromJSON(a.observed));
      mergeStat(alByActivity[i].model, statFromJSON(a.model));
      mergeStat(alByActivity[i].diff, statFromJSON(a.diff));
    });
    perDay.push(...part.perDay);
  }
  perDay.sort((a, b) => String(a.day).localeCompare(String(b.day)));

  const overallG = groups.get("overall") ?? newGroup();
  const sectorKeys = [0, 1, 2, 3];
  const yearKeys = LAT_TABLE_YEARS.map(String);
  const monthKeys = Array.from(
    new Set(
      [...groups.keys()]
        .filter((k) => k.startsWith("month:"))
        .map((k) => k.slice(6)),
    ),
  ).sort();

  const overall = groupSummary(overallG);
  const byActivity = [0, 1].map((i) => {
    const g = groups.get(`activity:${i}`) ?? newGroup();
    return { ...groupSummary(g, ACTIVITY_LABELS[i]), activity: i === 0 ? "active" : "quiet" };
  });
  const bySector = SECTORS.map((s, i) => {
    const g = groups.get(`sector:${i}`) ?? newGroup();
    return { ...groupSummary(g), sector: s.label };
  });
  const byYear = yearKeys
    .map((y) => {
      const g = groups.get(`year:${y}`);
      return g ? { year: Number(y), ...groupSummary(g) } : null;
    })
    .filter((x) => x !== null);
  const byMonth = monthKeys
    .map((m) => {
      const g = groups.get(`month:${m}`);
      return g ? { month: m, ...groupSummary(g) } : null;
    })
    .filter((x) => x !== null);

  const diffuseOverall = diffuseSummary(overallG);
  const diffuseBySector = SECTORS.map((s, i) => {
    const g = groups.get(`sector:${i}`) ?? newGroup();
    return { ...diffuseSummary(g, s.label), sector: s.label };
  });
  const diffuseByActivity = [0, 1].map((i) => {
    const g = groups.get(`activity:${i}`) ?? newGroup();
    return { ...diffuseSummary(g, ACTIVITY_LABELS[i]), activity: i === 0 ? "active" : "quiet" };
  });

  // AACGM baseline
  const aacgmOverall = coordSummary(overallG.aacgm);
  const aacgmBySector = SECTORS.map((s, i) => {
    const g = groups.get(`sector:${i}`) ?? newGroup();
    return { sector: s.label, ...coordSummary(g.aacgm) };
  });
  const aacgmByActivity = [0, 1].map((i) => {
    const g = groups.get(`activity:${i}`) ?? newGroup();
    return {
      label: ACTIVITY_LABELS[i],
      activity: i === 0 ? "active" : "quiet",
      times: g.rowCount,
      ...coordSummary(g.aacgm),
    };
  });
  const aacgmDiffuseOverall = diffuseSummary({ ...overallG, cgm: overallG.aacgm });
  const aacgmDiffuseBySector = SECTORS.map((s, i) => {
    const g = groups.get(`sector:${i}`) ?? newGroup();
    return { ...diffuseSummary({ ...g, cgm: g.aacgm }, s.label), sector: s.label };
  });
  const aacgmDiffuseByActivity = [0, 1].map((i) => {
    const g = groups.get(`activity:${i}`) ?? newGroup();
    return { ...diffuseSummary({ ...g, cgm: g.aacgm }, ACTIVITY_LABELS[i]), activity: i === 0 ? "active" : "quiet" };
  });

  const change = (a: Record<string, unknown> | null, b: Record<string, unknown> | null) => {
    if (!a || !b) return null;
    return {
      bias: round1(Number(b.bias) - Number(a.bias)),
      mae: round1(Number(b.mae) - Number(a.mae)),
      rmse: round1(Number(b.rmse) - Number(a.rmse)),
    };
  };
  const cgmOverall = coordSummary(overallG.cgm) as {
    equatorward: Record<string, number>;
    poleward: Record<string, number>;
    width: Record<string, number>;
    diffuseBoundary: Record<string, number>;
    widthVsDiffuse: Record<string, number>;
  };
  const aacgmOverallS = aacgmOverall as typeof cgmOverall;
  const coordinateComparison = {
    cgm: { overall, bySector, byActivity },
    aacgmBaseline: {
      overall: aacgmOverall,
      bySector: aacgmBySector,
      byActivity: aacgmByActivity,
      diffuseComparison: {
        overall: aacgmDiffuseOverall,
        bySector: aacgmDiffuseBySector,
        byActivity: aacgmDiffuseByActivity,
      },
    },
    change: {
      equatorward: change(aacgmOverallS.equatorward, cgmOverall.equatorward),
      poleward: change(aacgmOverallS.poleward, cgmOverall.poleward),
      width: change(aacgmOverallS.width, cgmOverall.width),
      diffuseBoundary: change(aacgmOverallS.diffuseBoundary, cgmOverall.diffuseBoundary),
      widthVsDiffuse: change(aacgmOverallS.widthVsDiffuse, cgmOverall.widthVsDiffuse),
    },
  };

  const evaluatedDays = days.length;
  const sampledDays = perDay.filter((d) => Number(d.evaluatedRows) > 0).length;

  const result = {
    checkedAt: new Date().toISOString(),
    description:
      "Vergleich des Feldstein-Starkov-Ovals (WINDMI-Modell-AL, 7 h Vorgeschichte) mit Auroralgrenzen aus IMAGE-FUV-WIC (Version 2) an allen Tagen mit WIC-Grenzen (Mai 2000 - Oktober 2002) in gemeinsamen korrigierten geomagnetischen Koordinaten (CGM), inklusive Vergleich mit der Modellgrenze des diffusen Polarlichts, einer AACGM-Baseline und einer genäherten AACGM-nach-CGM-Umrechnung mit geprüfter Genauigkeit.",
    period: {
      firstDay: days[0] ?? null,
      lastDay: days[days.length - 1] ?? null,
      daysWithWicFiles: evaluatedDays,
      daysEvaluated: sampledDays,
      note: "Ausgewertet werden alle WIC-Zeitpunkte der Tage im Zeitraum mit mindestens einer gültigen beidseitigen Grenze. Für jeden 5-Minuten-OMNI-Schritt läuft WINDMI über die vorherigen 7 h ab dem Nullzustand (gleitendes Fenster wie im 7-Tage-Skript); ausgewertet wird der ganze Tag 00:00-24:00 UTC.",
    },
    sources: {
      model: "WINDMI (nominale Parameter, lambda_AL = 3275 A/nT) + Feldstein-Starkov-Oval; Solarwind: OMNI_HRO_5MIN (NASA CDAWeb HAPI, 5-min, 2000-2002)",
      satellite: {
        name: "IMAGE FUV WIC auroral luminosity boundaries, version 2 (EALB/PALB)",
        citation:
          "Chisham, G. (2022): Ionospheric boundaries derived from IMAGE satellite mission data (May 2000 - October 2002) - VERSION 2.0. NERC EDS UK Polar Data Centre, doi:10.5285/fa592594-93e0-4ee1-8268-b031ce21c3ca",
        equatorwardUrl: EALB_URL,
        polewardUrl: PALB_URL,
        coordinates: "AACGM latitude, 24 one-hour MLT bins (00-01 ... 23-24 MLT)",
      },
      coordinateConversion: {
        aacgm:
          "Shepherd, S. G. (2014): Altitude-adjusted corrected geomagnetic coordinates: Definition and functional approximations, J. Geophys. Res. Space Physics, 119, 7501-7521, doi:10.1002/2014JA020264; AACGM-v2 C library v2.7",
        igrf: "IGRF-14 (International Geomagnetic Reference Field, 14th generation)",
        cgm:
          "Hapgood, M. A. (1992): Space physics coordinate transformations: A user guide, Planet. Space Sci., 40, 711-717; Gustafsson et al. (1992); NASA OMNIWeb CGM service (https://omniweb.gsfc.nasa.gov/vitmo/cgm.html)",
      },
    },
    method: {
      coordinateSystem: "CGM (korrigierte geomagnetische Breite und MLT)",
      coordinateConversion:
        "AACGM -> geografisch (AACGM-v2) -> IGRF-14-Feldlinie zum Dipoläquator und zurück auf 110 km (CGM) fuer die Referenztabelle der 7 Tage; fuer alle Tage Naeherung ueber zwei Lookup-Tabellen (siehe meta.approximation).",
      spinupHours: SPINUP_HOURS,
      spinupStart: "Gleitendes 7-h-Fenster vor jedem 5-Minuten-OMNI-Schritt, Start aus dem Nullzustand (wie scripts/check-oval-satellite.mts).",
      omniStepMinutes: 5,
      mltBinCenters: "00:30, 01:30, ..., 23:30 MLT (AACGM-Bin-Mittelpunkt)",
      modelMltInterpolation:
        "Modelloval linear zwischen 0,25-h-MLT-Stützstellen interpoliert: äquatorwärtige und diffuse Grenze am CGM-MLT der äquatorwärtigen WIC-Grenze, polwärtige Grenze am CGM-MLT der polwärtigen WIC-Grenze, Breite am mittleren CGM-MLT beider Grenzen.",
      deviation: "Satellit (CGM) minus Modell (CGM) in Grad magnetischer Breite (MLAT). Positiv = Satellit weiter polwärts oder breiter.",
      diffuseComparison:
        "Die WIC-Grenze wird zusätzlich mit der Feldstein-Starkov-Grenze des diffusen Polarlichts (m = 2) verglichen. Bias- und MAE-Reduktion positiv = Abweichung wird kleiner, wenn die diffuse Modellgrenze statt der Hauptoval-Grenze (m = 1) verwendet wird.",
      activityClass: "Aktiv: beobachtetes AL <= -100 nT; ruhig: > -100 nT (OMNI-AL am zugeordneten 5-min-Zeitpunkt).",
      aacgmBaseline:
        "Dieselbe Stichprobe wird zusätzlich in AACGM gerechnet (Satellit AACGM, Modell am AACGM-MLT-Bin-Mittelpunkt mit 0,25-h-Raster). Die Differenz CGM minus AACGM zeigt den Effekt der Koordinatenkorrektur.",
      maxTimeOffsetMinutes: round1(counts.maxTimeOffsetMin),
    },
    meta: {
      approximation: {
        method: [
          "CGM-Breite: Tabelle je Jahr (2000, 2001, 2002) fuer AACGM-Breiten 50-85 Grad (Schritt 0,5 Grad) und die 24 WIC-MLT-Bin-Mittelpunkte, berechnet mit dem exakten Verfahren (scripts/aacgm_to_cgm.c) an einem Datum Mitte des Jahres (2. Juli 12:00 UTC); lineare Interpolation in der AACGM-Breite.",
          "CGM-MLT: Stundenraster 2000-05-01 bis 2002-11-01 fuer die 24 WIC-MLT-Bins und 7 AACGM-Breiten (30, 40, 50, 60, 70, 80, 85 Grad), berechnet mit scripts/lib/aacgm_mlt_fast.c (gleiche AACGM-v2- und Sonnengeometrie, ohne Feldlinien-Trace; CGM-MLT braucht den Trace nicht); lineare Interpolation in Zeit und AACGM-Breite.",
        ],
        reason:
          "Die exakte Umrechnung kostet etwa 5-40 ms pro Grenzpunkt; bei Millionen Punkten fuer alle Tage waere das viele Stunden Rechenzeit. Die Tabellen werden einmalig im Cache erzeugt (etwa 1,5 min).",
        validation: approxValidation,
        cache: CACHE,
      },
      runtimeSeconds: elapsedSeconds,
      workerShards: SHARD_COUNT,
      script: "scripts/check-oval-satellite-all.mts",
      dataSource: "public/data/validation-oval-satellite.json (7-Tage-Studie) und public/data/validation-oval-satellite-cgm.json (exakte CGM-Tabelle der 7 Tage)",
    },
    counts,
    overall,
    byActivity,
    bySector,
    byYear,
    byMonth,
    diffuseComparison: {
      overall: diffuseOverall,
      bySector: diffuseBySector,
      byActivity: diffuseByActivity,
    },
    coordinateComparison,
    alComparison: {
      nTimes: alOverall.observed.n,
      observedAl: summarizeStat(alOverall.observed),
      modelAl: summarizeStat(alOverall.model),
      modelMinusObserved: summarizeStat(alOverall.diff),
      modelMinusObservedByActivity: alByActivity.map((a, i) => ({
        label: ACTIVITY_LABELS[i],
        activity: i === 0 ? "active" : "quiet",
        nTimes: a.times,
        observedAlMean: simpleMeanS(a.observed),
        modelAlMean: simpleMeanS(a.model),
        meanDiff:
          a.observed.n > 0 ? round1(a.model.sum / a.model.n - a.observed.sum / a.observed.n) : null,
      })),
    },
    perDay,
  };

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(result) + "\n");

  console.log(`Geschrieben: ${OUT}`);
  console.log(
    `Tage mit WIC-Dateien: ${evaluatedDays}; ausgewertete Tage: ${sampledDays}; WIC-Zeilen: ${counts.satelliteRows}; ausgewertet: ${counts.evaluatedRows} Zeilen, ${counts.sectorPairs} MLT-Sektoren`,
  );
  console.log(
    `Ausgeschlossen: ${counts.excludedNoSpinup} ohne 7 h, ${counts.excludedNoAl} ohne AL, ${counts.excludedNoModel} ohne Modell, ${counts.excludedNoBoundary} ohne Grenze, ${counts.excludedNoCgm} ohne CGM`,
  );
  console.log("Approximation:", JSON.stringify(approxValidation));
  console.log("CGM Gesamt:", JSON.stringify(overall));
  console.log("CGM je Aktivitaet:");
  for (const a of byActivity) console.log(a.label, JSON.stringify(a));
  console.log("CGM je MLT-Bereich:");
  for (const s of bySector) {
    console.log(s.sector, "n", s.nSectors, "| eq", JSON.stringify(s.equatorward), "| pole", JSON.stringify(s.poleward), "| width", JSON.stringify(s.width));
  }
  console.log("Diffuses Polarlicht gesamt:", JSON.stringify(diffuseOverall));
  for (const d of diffuseByActivity) {
    console.log(d.label, "n", d.nSectors, "| eq", JSON.stringify(d.equatorward), "| diffus", JSON.stringify(d.diffuse), "| Reduktion Bias", d.biasReduction, "MAE", d.maeReduction);
  }
  console.log("AACGM Baseline Gesamt:", JSON.stringify(aacgmOverall));
  console.log("Aenderung CGM - AACGM:", JSON.stringify(coordinateComparison.change));
  console.log("AL:", JSON.stringify(result.alComparison));
}

function simpleMeanS(s: SimpleStats): number | null {
  return s.n ? round1(s.sum / s.n) : null;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main(): Promise<void> {
  if (INTERNAL) {
    await internalTask(INTERNAL);
    return;
  }
  const started = Date.now();
  mkdirSync(CACHE, { recursive: true });
  await ensureTools();
  await Promise.all([ensureWic(), ensureOmni()]);
  await ensureTables();
  loadLatTables();
  loadMltTable();
  const days = await listWicDays();
  if (days.length === 0) throw new Error("Keine WIC-Tage gefunden.");
  console.log(`WIC-Tage: ${days.length} (${days[0]} bis ${days[days.length - 1]})`);
  const approxValidation = validateApprox();

  if (SHARD_ENV) {
    const [iStr, nStr] = SHARD_ENV.split("/");
    await runShard(Number(iStr), Number(nStr), days);
    return;
  }

  // Count satellite rows over all days (for the satelliteDays / satelliteRows counts)
  const satDays = new Set(days);
  const totalSatRows = {
    e: (await readWicForDays(join(CACHE, "EALB_wic_v2.txt"), satDays)).rows.size,
  };
  console.log(`WIC-Zeitpunkte in EALB: ${totalSatRows.e}`);

  // Clear old parts
  mkdirSync(PARTS_DIR, { recursive: true });
  const shards = Math.min(SHARD_COUNT, days.length);
  console.log(`Starte ${shards} Worker ...`);
  await Promise.all(Array.from({ length: shards }, (_, i) => spawnInternal(`shard:${i}/${shards}`)));
  const parts: PartResult[] = [];
  for (let i = 0; i < shards; i++) {
    parts.push(JSON.parse(readFileSync(join(PARTS_DIR, `part_${i}.json`), "utf8")) as PartResult);
  }
  mergeAndWrite(parts, days, days.length, approxValidation, Math.round((Date.now() - started) / 1000));
}

// Internal shard task: reuse OVAL_ALL_INTERNAL="shard:i/n" via worker entry.
if (INTERNAL.startsWith("shard:")) {
  const [iStr, nStr] = INTERNAL.slice(6).split("/");
  const days = await listWicDays();
  await runShard(Number(iStr), Number(nStr), days);
  process.exit(0);
}

await main();
