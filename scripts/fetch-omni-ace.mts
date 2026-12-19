/**
 * Build OMNI-like 5-minute solar-wind files and 1-minute AL files for the
 * probabilistic model when NASA CDAWeb HAPI (OMNI) is not reachable.
 *
 * Solar wind: ACE 1-minute real-time MAG and SWEPAM daily files from the NOAA
 * SWPC archive via NASA Solarsoft. Each minute is shifted to Earth with the
 * same formula as the live app: (1.5e9 m - 10 R_E) / v. The samples are
 * averaged into 5-minute bins (UTC grid); gaps up to 30 min are filled forward.
 * Output omni_YYYY.csv has the same columns as the CDAWeb OMNI_HRO_5MIN file:
 * time, BY_GSM, BZ_GSM, flow_speed, Vx, proton_density, T, AL_INDEX (Vx, T and
 * AL are empty; the training script only uses By, Bz, v and density).
 *
 * AL: WDC for Geomagnetism, Kyoto, HAPI min_ae (1-minute provisional AL),
 * written as al1m_YYYY.csv with one row per minute (empty when missing).
 *
 * Usage:
 *   node --experimental-strip-types scripts/fetch-omni-ace.mts /tmp/omni 2019-2024
 *   node --experimental-strip-types scripts/fetch-omni-ace.mts /tmp/omni 2019,2020
 * Cache: /tmp/omni/ace_daily and /tmp/omni/kyoto_ae_YYYY.csv
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DIR = process.argv[2] ?? "/tmp/omni";
const YEAR_ARG = process.argv[3] ?? "2019-2024";
const CACHE = join(DIR, "ace_daily");
const MIN = 60_000;
const STEP = 5 * MIN;
const H = 60 * MIN;
const RE = 6.371e6;
const CONCURRENCY = 16;

function parseYears(arg: string): number[] {
  const m = /^(\d{4})-(\d{4})$/.exec(arg);
  if (m) {
    const out: number[] = [];
    for (let y = Number(m[1]); y <= Number(m[2]); y++) out.push(y);
    return out;
  }
  return arg.split(",").map(Number).filter(Number.isFinite);
}

const YEARS = parseYears(YEAR_ARG);
mkdirSync(DIR, { recursive: true });
mkdirSync(CACHE, { recursive: true });

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

async function fetchText(url: string, timeoutMs = 60_000, tries = 4): Promise<string> {
  let last: unknown = null;
  for (let a = 0; a < tries; a++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 800 * (a + 1)));
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}

async function aceDay(dayMs: number): Promise<{ mag: string; sw: string }> {
  const d = new Date(dayMs);
  const tag = `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
  const magPath = join(CACHE, `ace_${tag}_mag.txt`);
  const swPath = join(CACHE, `ace_${tag}_swepam.txt`);
  const get = async (path: string, url: string) => {
    if (existsSync(path)) {
      const t = readFileSync(path, "utf8");
      if (t.length > 100) return t;
    }
    const t = await fetchText(url);
    writeFileSync(path, t);
    return t;
  };
  const base = "https://sohoftp.nascom.nasa.gov/sdb/goes/ace/daily";
  const [mag, sw] = await Promise.all([
    get(magPath, `${base}/${tag}_ace_mag_1m.txt`),
    get(swPath, `${base}/${tag}_ace_swepam_1m.txt`),
  ]);
  return { mag, sw };
}

interface MinuteRow {
  by: number;
  bz: number;
  v: number;
  n: number;
}

function parseDay(mag: string, sw: string, out: Map<number, MinuteRow>): void {
  const magMap = new Map<number, { by: number; bz: number }>();
  for (const line of mag.split(/\r?\n/)) {
    if (!/^\d{4}\s+\d{2}\s+\d{2}\s+\d{4}/.test(line)) continue;
    const p = line.trim().split(/\s+/);
    const [yr, mo, da, hhmm, , , status, , by, bz] = p;
    if (Number(status) !== 0) continue;
    const yv = Number(by);
    const zv = Number(bz);
    if (!Number.isFinite(yv) || !Number.isFinite(zv) || Math.abs(yv) > 999 || Math.abs(zv) > 999) continue;
    const t = Date.UTC(Number(yr), Number(mo) - 1, Number(da), Number(hhmm.slice(0, 2)), Number(hhmm.slice(2, 4)));
    magMap.set(t, { by: yv, bz: zv });
  }
  for (const line of sw.split(/\r?\n/)) {
    if (!/^\d{4}\s+\d{2}\s+\d{2}\s+\d{4}/.test(line)) continue;
    const p = line.trim().split(/\s+/);
    const [yr, mo, da, hhmm, , , status, density, speed] = p;
    if (Number(status) !== 0) continue;
    const nv = Number(density);
    const vv = Number(speed);
    if (!Number.isFinite(nv) || !Number.isFinite(vv) || nv < 0 || nv > 999 || vv < 50 || vv > 5000) continue;
    const t = Date.UTC(Number(yr), Number(mo) - 1, Number(da), Number(hhmm.slice(0, 2)), Number(hhmm.slice(2, 4)));
    const m = magMap.get(t);
    if (!m) continue;
    out.set(t, { by: m.by, bz: m.bz, v: vv, n: nv });
  }
}

async function buildSolarWind(year: number): Promise<void> {
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year + 1, 0, 1);
  const days: number[] = [];
  for (let d = start; d < end; d += 24 * H) days.push(d);
  const rows = new Map<number, MinuteRow>();
  let next = 0;
  let done = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= days.length) return;
      try {
        const { mag, sw } = await aceDay(days[i]);
        parseDay(mag, sw, rows);
      } catch (e) {
        console.warn(`ACE ${new Date(days[i]).toISOString().slice(0, 10)}:`, e instanceof Error ? e.message : e);
      }
      done++;
      if (done % 30 === 0 || done === days.length) {
        process.stdout.write(`\r${year}: ACE ${done}/${days.length} Tage   `);
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  process.stdout.write("\n");

  const grid: number[] = [];
  for (let t = start; t < end; t += STEP) grid.push(t);
  const n = grid.length;
  const sum = new Float64Array(n);
  const cnt = new Uint16Array(n);
  const acc = new Map<number, { by: number; bz: number; v: number; n: number; k: number }>();
  for (const [t, r] of rows) {
    const delaySec = (1.5e9 - 10 * RE) / (Math.max(r.v, 50) * 1000);
    const bin = Math.floor((t + delaySec * 1000) / STEP) * STEP;
    if (bin < start || bin >= end) continue;
    const a = acc.get(bin);
    if (a) {
      a.by += r.by;
      a.bz += r.bz;
      a.v += r.v;
      a.n += r.n;
      a.k++;
    } else {
      acc.set(bin, { ...r, k: 1 });
    }
  }
  const raw = { by: new Float64Array(n), bz: new Float64Array(n), v: new Float64Array(n), nm: new Float64Array(n) };
  raw.by.fill(NaN);
  raw.bz.fill(NaN);
  raw.v.fill(NaN);
  raw.nm.fill(NaN);
  for (let i = 0; i < n; i++) {
    const a = acc.get(grid[i]);
    if (!a) continue;
    raw.by[i] = a.by / a.k;
    raw.bz[i] = a.bz / a.k;
    raw.v[i] = a.v / a.k;
    raw.nm[i] = a.n / a.k;
  }
  const fill = (arr: Float64Array, maxGap: number) => {
    const out = Float64Array.from(arr);
    let last = NaN;
    let gap = 0;
    for (let i = 0; i < out.length; i++) {
      if (Number.isFinite(out[i])) {
        last = out[i];
        gap = 0;
      } else if (Number.isFinite(last) && gap < maxGap) {
        out[i] = last;
        gap++;
      } else gap++;
    }
    return out;
  };
  const by = fill(raw.by, 6);
  const bz = fill(raw.bz, 6);
  const v = fill(raw.v, 6);
  const dens = fill(raw.nm, 6);
  const valid = raw.by.reduce((s, x) => s + (Number.isFinite(x) ? 1 : 0), 0);
  const lines = ["time,BY_GSM,BZ_GSM,flow_speed,Vx,proton_density,T,AL_INDEX"];
  for (let i = 0; i < n; i++) {
    const tIso = new Date(grid[i]).toISOString();
    const f = (x: number, d: number) => (Number.isFinite(x) ? x.toFixed(d) : "");
    lines.push(
      `${tIso},${f(by[i], 2)},${f(bz[i], 2)},${f(v[i], 1)},,${f(dens[i], 2)},,`,
    );
  }
  // sum/cnt arrays are not used further; keep names referenced to avoid lint confusion.
  void sum;
  void cnt;
  writeFileSync(join(DIR, `omni_${year}.csv`), lines.join("\n") + "\n");
  console.log(`${year}: omni_${year}.csv (${n} 5-min rows, ${valid} Bins mit ACE-Daten, ${((valid / n) * 100).toFixed(1)} %)`);
}

async function buildAl(year: number): Promise<void> {
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year + 1, 0, 1);
  const cachePath = join(DIR, `kyoto_ae_${year}.csv`);
  let text: string;
  if (existsSync(cachePath) && readFileSync(cachePath, "utf8").length > 1000) {
    text = readFileSync(cachePath, "utf8");
  } else {
    const qs =
      `id=min_ae&time.min=${encodeURIComponent(new Date(start).toISOString().slice(0, 19) + "Z")}` +
      `&time.max=${encodeURIComponent(new Date(end - MIN).toISOString().slice(0, 19) + "Z")}`;
    text = await fetchText(`https://wdc.kugi.kyoto-u.ac.jp/hapi/data?${qs}`, 180_000, 3);
    writeFileSync(cachePath, text);
  }
  const map = new Map<number, number>();
  for (const line of text.split(/\r?\n/)) {
    if (!/^\d{4}-/.test(line)) continue;
    const p = line.split(",");
    const t = Date.parse(p[0]);
    const al = Number(p[2]);
    if (Number.isFinite(t) && Number.isFinite(al) && Math.abs(al) < 99999) map.set(t, al);
  }
  const lines = ["time,AL_INDEX"];
  let count = 0;
  for (let t = start; t < end; t += MIN) {
    const al = map.get(t);
    if (al !== undefined) count++;
    lines.push(`${new Date(t).toISOString()},${al !== undefined ? Math.round(al) : ""}`);
  }
  writeFileSync(join(DIR, `al1m_${year}.csv`), lines.join("\n") + "\n");
  console.log(`${year}: al1m_${year}.csv (${count} AL-Werte, ${((count / ((end - start) / MIN)) * 100).toFixed(1)} %)`);
}

for (const year of YEARS) {
  console.log(`\n=== ${year} ===`);
  await buildSolarWind(year);
  await buildAl(year);
}
console.log("\nfertig");
