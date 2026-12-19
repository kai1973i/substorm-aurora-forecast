/**
 * Gegenprobe: replay geomagnetic storms (G1 to G5, Kp >= 5- = 4.67) since 2023
 * with the app's models and compare them with observations.
 *
 * Storm selection (reproducible, same rule for all levels):
 *   GFZ Kp index 2023-01-01 until now (https://kp.gfz.de/app/json/, CC BY 4.0).
 *   A storm slot has Kp >= 4.67 (Kp 5- or higher). Slots with a gap of at most
 *   12 h are merged into one storm. The level is the NOAA G-scale of the highest
 *   Kp in the storm: G1 >= 4.67, G2 >= 5.67, G3 >= 6.67, G4 >= 7.67, G5 >= 9.0.
 *   Window: first slot - 24 h to last slot + 21 h (12 h WINDMI spin-up and 4 h
 *   feature history included). Storms with too few valid ACE or AL data are
 *   skipped and listed in the log.
 *
 * Data:
 *   - Solar wind: ACE 1-minute real-time ME and SWEPAM daily files from the
 *     NOAA SWPC archive via NASA Solarsoft
 *     (https://sohoftp.nascom.nasa.gov/sdb/goes/ace/daily/YYYYMMDD_ace_mag_1m.txt
 *      and ..._swepam_1m.txt). Bx/By/Bz are GSM; density p/cc, speed km/s.
 *   - AL, Dst: WDC for Geomagnetism, Kyoto, HAPI
 *     (https://wdc.kugi.kyoto-u.ac.jp/hapi, min_ae and hour_dst).
 *   - Kp: GFZ Potsdam (https://kp.gfz.de/app/json/).
 *
 * Processing:
 *   - ACE is at L1; each 1-min sample is shifted to Earth time by
 *     (1.5e9 m - 10 R_E) / v, the same delay formula as the live app, and
 *     averaged into 5-minute bins. Short gaps (<= 30 min) are filled forward.
 *   - AL is averaged into the same 5-minute bins (mean of 5 one-minute values).
 *   - WINDMI: nominal parameters (Mays et al. 2009), rectified v*Bs coupling,
 *     lambda_AL = 3275 A/nT; metrics after 12 h spin-up vs observed AL.
 *   - Probabilistic model v3.0.0: same 10 features and coefficients as the
 *     live app; onset target from the Newell & Gjerloev (2011) criteria on
 *     1-min AL (onset in the next 60 min). Alert threshold 0.5.
 *
 * Output:
 *   public/data/storms/index.json     overview (metadata + metrics)
 *   public/data/storms/<slug>.json    series + metrics per storm
 *
 * Run:
 *   node --experimental-strip-types scripts/build-storm-replay.mts
 * Cache (re-download if missing): /tmp/storm-replay
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  simulateWindmi,
  type SolarWindSample,
} from "../src/lib/windmi.ts";
import {
  predictOnsetProbability,
  PROB_MODEL,
} from "../src/lib/probabilistic.ts";

const CACHE = process.env.STORM_CACHE ?? "/tmp/storm-replay";
const OUT_DIR = process.env.STORM_OUT ?? "public/data/storms";
const MIN = 60_000;
const STEP_MS = 5 * MIN;
const H = 60 * MIN;
const DAY = 24 * H;
const RE = 6.371e6;
const K_THRESHOLD = 4.66; // Kp 5- = 4.667 (G1 or higher)
const MERGE_GAP_MS = 12 * H;
const PRE_MS = 24 * H;
const POST_MS = 21 * H;
const SPINUP_STEPS = 144; // 12 h
const PRIMARY_THRESHOLD = 0.5;
const HORIZON_MS = 60 * MIN;

mkdirSync(CACHE, { recursive: true });
mkdirSync(OUT_DIR, { recursive: true });
// Remove old storm files so skipped storms do not leave stale pages behind.
for (const f of readdirSync(OUT_DIR)) {
  if (f.endsWith(".json")) unlinkSync(join(OUT_DIR, f));
}

async function fetchText(url: string, timeoutMs = 60_000, tries = 3): Promise<string> {
  let lastErr: unknown = null;
  for (let a = 0; a < tries; a++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) throw new Error(`HTTP ${res.status} für ${url}`);
      return await res.text();
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

async function cached(name: string, url: string, timeoutMs = 60_000): Promise<string> {
  const path = join(CACHE, name);
  if (existsSync(path) && readFileSync(path, "utf8").length > 100) {
    return readFileSync(path, "utf8");
  }
  const text = await fetchText(url, timeoutMs);
  writeFileSync(path, text);
  return text;
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function isoDay(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
}

function isoMinute(ms: number): string {
  return new Date(ms).toISOString().slice(0, 19) + "Z";
}

function round(x: number | null, d = 3): number | null {
  if (x === null || !Number.isFinite(x)) return null;
  const f = 10 ** d;
  return Math.round(x * f) / f;
}

function kpNotation(k: number): string {
  const base = Math.floor(k + 1e-9);
  const third = Math.round((k - base) * 3);
  if (third === 0) return String(base);
  if (third === 1) return `${base}+`;
  return `${base + 1}−`;
}

const MONTHS = [
  "Januar", "Februar", "März", "April", "Mai", "Juni",
  "Juli", "August", "September", "Oktober", "November", "Dezember",
];

function dateLabel(startMs: number, endMs: number): string {
  const a = new Date(startMs);
  const b = new Date(endMs);
  const da = `${a.getUTCDate()}. ${MONTHS[a.getUTCMonth()]} ${a.getUTCFullYear()}`;
  const db = `${b.getUTCDate()}. ${MONTHS[b.getUTCMonth()]} ${b.getUTCFullYear()}`;
  return da === db ? da : `${da} – ${db}`;
}

// ---------- ACE parsing ----------

interface AceMagRow { t: number; by: number; bz: number }
interface AcePlasmaRow { t: number; n: number; v: number }

function parseAceMag(text: string): AceMagRow[] {
  const out: AceMagRow[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!/^\d{4}\s+\d{2}\s+\d{2}\s+\d{4}/.test(line)) continue;
    const p = line.trim().split(/\s+/);
    const [yr, mo, da, hhmm, , , status, , by, bz] = p;
    if (Number(status) !== 0) continue;
    const yv = Number(by);
    const zv = Number(bz);
    if (!Number.isFinite(yv) || !Number.isFinite(zv) || Math.abs(yv) > 999 || Math.abs(zv) > 999) continue;
    const hh = Number(hhmm.slice(0, 2));
    const mm = Number(hhmm.slice(2, 4));
    out.push({ t: Date.UTC(Number(yr), Number(mo) - 1, Number(da), hh, mm), by: yv, bz: zv });
  }
  return out;
}

function parseAcePlasma(text: string): AcePlasmaRow[] {
  const out: AcePlasmaRow[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!/^\d{4}\s+\d{2}\s+\d{2}\s+\d{4}/.test(line)) continue;
    const p = line.trim().split(/\s+/);
    const [yr, mo, da, hhmm, , , status, density, speed] = p;
    if (Number(status) !== 0) continue;
    const nv = Number(density);
    const vv = Number(speed);
    if (!Number.isFinite(nv) || !Number.isFinite(vv)) continue;
    if (nv < 0 || nv > 999 || vv < 50 || vv > 5000) continue;
    const hh = Number(hhmm.slice(0, 2));
    const mm = Number(hhmm.slice(2, 4));
    out.push({ t: Date.UTC(Number(yr), Number(mo) - 1, Number(da), hh, mm), n: nv, v: vv });
  }
  return out;
}

async function loadAceDay(dayMs: number): Promise<{ mag: AceMagRow[]; plasma: AcePlasmaRow[] }> {
  const d = isoDay(dayMs);
  const magText = await cached(
    `ace_${d}_mag.txt`,
    `https://sohoftp.nascom.nasa.gov/sdb/goes/ace/daily/${d}_ace_mag_1m.txt`,
  );
  const plasmaText = await cached(
    `ace_${d}_swepam.txt`,
    `https://sohoftp.nascom.nasa.gov/sdb/goes/ace/daily/${d}_ace_swepam_1m.txt`,
  );
  return { mag: parseAceMag(magText), plasma: parseAcePlasma(plasmaText) };
}

// ---------- Kyoto HAPI ----------

async function fetchKyotoAl(slug: string, startMs: number, endMs: number): Promise<Map<number, number>> {
  const qs =
    `id=min_ae&time.min=${encodeURIComponent(isoMinute(startMs))}` +
    `&time.max=${encodeURIComponent(isoMinute(endMs))}`;
  const rangeTag = `${isoDay(startMs)}_${isoDay(endMs)}`;
  const text = await cached(`kyoto_${slug}_${rangeTag}_al.csv`, `https://wdc.kugi.kyoto-u.ac.jp/hapi/data?${qs}`, 90_000);
  const map = new Map<number, number>();
  for (const line of text.split(/\r?\n/)) {
    if (!/^\d{4}-/.test(line)) continue;
    const p = line.split(",");
    const t = Date.parse(p[0]);
    const al = Number(p[2]); // columns: time, AE, AL, AU, AO, version
    if (Number.isFinite(t) && Number.isFinite(al) && Math.abs(al) < 99999) map.set(t, al);
  }
  return map;
}

async function fetchKyotoDst(slug: string, startMs: number, endMs: number): Promise<Map<number, number>> {
  const qs =
    `id=hour_dst&time.min=${encodeURIComponent(isoMinute(startMs))}` +
    `&time.max=${encodeURIComponent(isoMinute(endMs))}`;
  const rangeTag = `${isoDay(startMs)}_${isoDay(endMs)}`;
  const text = await cached(`kyoto_${slug}_${rangeTag}_dst.csv`, `https://wdc.kugi.kyoto-u.ac.jp/hapi/data?${qs}`, 60_000);
  const map = new Map<number, number>();
  for (const line of text.split(/\r?\n/)) {
    if (!/^\d{4}-/.test(line)) continue;
    const p = line.split(",");
    const t = Date.parse(p[0]);
    const dst = Number(p[1]);
    if (Number.isFinite(t) && Number.isFinite(dst) && Math.abs(dst) < 99999) map.set(t, dst);
  }
  return map;
}

async function fetchKp(): Promise<{ t: number; kp: number }[]> {
  const now = new Date();
  const end = `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-${pad(now.getUTCDate())}T00:00:00Z`;
  const url = `https://kp.gfz.de/app/json/?start=2023-01-01T00:00:00Z&end=${end}&index=Kp`;
  const text = await fetchText(url, 60_000);
  writeFileSync(join(CACHE, "kp_latest.json"), text);
  const j = JSON.parse(text) as { Kp: number[]; datetime: string[] };
  const out: { t: number; kp: number }[] = [];
  for (let i = 0; i < j.Kp.length; i++) {
    const t = Date.parse(j.datetime[i]);
    if (Number.isFinite(t) && Number.isFinite(j.Kp[i])) out.push({ t, kp: j.Kp[i] });
  }
  return out;
}

// ---------- Storm detection ----------

type StormLevel = "G1" | "G2" | "G3" | "G4" | "G5";

function stormLevel(kp: number): StormLevel {
  if (kp >= 9.0) return "G5";
  if (kp >= 7.66) return "G4";
  if (kp >= 6.66) return "G3";
  if (kp >= 5.66) return "G2";
  return "G1";
}

interface StormDef {
  slug: string;
  startMs: number;
  endMs: number;
  firstSlotMs: number;
  lastSlotMs: number;
  kpMax: number;
  level: StormLevel;
  dateLabel: string;
  highSlots: number;
  stormHours: number;
}

function findStorms(kpSeries: { t: number; kp: number }[]): StormDef[] {
  const high = kpSeries.filter((x) => x.kp >= K_THRESHOLD).sort((a, b) => a.t - b.t);
  const groups: { t: number; kp: number }[][] = [];
  for (const h of high) {
    const g = groups[groups.length - 1];
    if (g && h.t - g[g.length - 1].t <= MERGE_GAP_MS) g.push(h);
    else groups.push([h]);
  }
  const base = groups.map((g) => new Date(g[0].t).toISOString().slice(0, 10));
  const counts = new Map<string, number>();
  for (const b of base) counts.set(b, (counts.get(b) ?? 0) + 1);
  return groups.map((g, idx) => {
    const firstSlotMs = g[0].t;
    const lastSlotMs = g[g.length - 1].t;
    const kpMax = Math.max(...g.map((x) => x.kp));
    const startMs = firstSlotMs - PRE_MS;
    const endMs = lastSlotMs + POST_MS;
    const b = base[idx];
    // More than one storm can start on the same UTC day; add the start hour then.
    const slug = (counts.get(b) ?? 1) > 1
      ? `${b}-${pad(new Date(firstSlotMs).getUTCHours())}`
      : b;
    return {
      slug,
      startMs,
      endMs,
      firstSlotMs,
      lastSlotMs,
      kpMax,
      level: stormLevel(kpMax),
      dateLabel: dateLabel(firstSlotMs, lastSlotMs + 3 * H),
      highSlots: g.length,
      stormHours: round((lastSlotMs - firstSlotMs) / H, 1) ?? 0,
    };
  });
}

// Old slugs from the earlier G4/G5 selection (Kp >= 8-, slug = first slot date)
// stay reachable; the pages redirect them to the current storm page.
function findLegacyAliases(
  kpSeries: { t: number; kp: number }[],
  storms: StormDef[],
): { from: string; to: string }[] {
  const high = kpSeries.filter((x) => x.kp >= 7.66).sort((a, b) => a.t - b.t);
  const groups: { t: number; kp: number }[][] = [];
  for (const h of high) {
    const g = groups[groups.length - 1];
    if (g && h.t - g[g.length - 1].t <= MERGE_GAP_MS) g.push(h);
    else groups.push([h]);
  }
  const canonical = new Set(storms.map((s) => s.slug));
  const aliases: { from: string; to: string }[] = [];
  const seen = new Set<string>();
  for (const g of groups) {
    const first = g[0].t;
    const last = g[g.length - 1].t;
    const oldSlug = new Date(first).toISOString().slice(0, 10);
    const target = storms.find((s) => first >= s.startMs && last <= s.endMs);
    if (!target || target.slug === oldSlug || canonical.has(oldSlug) || seen.has(oldSlug)) continue;
    seen.add(oldSlug);
    aliases.push({ from: oldSlug, to: target.slug });
  }
  return aliases;
}

// ---------- Helpers for series ----------

function mean(arr: (number | null)[]): number | null {
  let s = 0;
  let c = 0;
  for (const x of arr) {
    if (x !== null && Number.isFinite(x)) {
      s += x;
      c++;
    }
  }
  return c > 0 ? s / c : null;
}

function fillForwardLimited(arr: number[], maxGap: number): number[] {
  const out = arr.slice();
  let last = NaN;
  let gap = 0;
  for (let i = 0; i < out.length; i++) {
    if (Number.isFinite(out[i])) {
      last = out[i];
      gap = 0;
    } else if (Number.isFinite(last) && gap < maxGap) {
      out[i] = last;
      gap++;
    } else {
      gap++;
      out[i] = NaN;
    }
  }
  // Back-fill a short leading gap with the first valid value.
  const first = out.findIndex((x) => Number.isFinite(x));
  if (first > 0 && first <= maxGap) {
    for (let i = 0; i < first; i++) out[i] = out[first];
  }
  return out;
}

function meanRange(a: number[], from: number, to: number): number {
  let s = 0;
  let c = 0;
  for (let i = from; i < to; i++) {
    const x = a[i];
    if (Number.isFinite(x)) {
      s += x;
      c++;
    }
  }
  return c >= Math.max(1, Math.floor((to - from) * 0.6)) ? s / c : NaN;
}

function findOnsets(times: number[], al: number[]): number[] {
  const onsets: number[] = [];
  let last = -Infinity;
  for (let i = 0; i + 30 < al.length; i++) {
    const a0 = al[i];
    if (!Number.isFinite(a0)) continue;
    if (
      Number.isFinite(al[i + 1]) &&
      Number.isFinite(al[i + 2]) &&
      Number.isFinite(al[i + 3]) &&
      al[i + 1] - a0 < -15 &&
      al[i + 2] - a0 < -30 &&
      al[i + 3] - a0 < -45
    ) {
      let sum = 0;
      let cnt = 0;
      let ok = true;
      for (let j = i + 4; j <= i + 29; j++) {
        if (!Number.isFinite(al[j])) {
          ok = false;
          break;
        }
        sum += al[j];
        cnt++;
      }
      if (ok && sum / cnt - a0 < -100) {
        const t = times[i];
        if (t - last >= 30 * MIN) {
          onsets.push(t);
          last = t;
        }
      }
    }
  }
  return onsets;
}

function calcAlMetrics(model: number[], obs: number[], from: number) {
  let n = 0;
  let sumO = 0;
  let sumP = 0;
  let sumOO = 0;
  let sumPP = 0;
  let sumOP = 0;
  let sumErr2 = 0;
  let minObs = Infinity;
  let minModel = Infinity;
  for (let i = from; i < model.length; i++) {
    if (!Number.isFinite(obs[i]) || !Number.isFinite(model[i])) continue;
    n++;
    sumO += obs[i];
    sumP += model[i];
    sumOO += obs[i] * obs[i];
    sumPP += model[i] * model[i];
    sumOP += obs[i] * model[i];
    sumErr2 += (model[i] - obs[i]) ** 2;
    minObs = Math.min(minObs, obs[i]);
    minModel = Math.min(minModel, model[i]);
  }
  if (n === 0) return { n: 0, arv: null, cor: null, rmse: null, minObs: null, minModel: null };
  const meanObs = sumO / n;
  const meanModel = sumP / n;
  const varO = sumOO / n - meanObs * meanObs;
  const varP = sumPP / n - meanModel * meanModel;
  const cov = sumOP / n - meanObs * meanModel;
  return {
    n,
    meanObs: round(meanObs, 1),
    meanModel: round(meanModel, 1),
    minObs: round(minObs, 1),
    minModel: round(minModel, 1),
    arv: round(sumErr2 / (n * varO), 3),
    cor: round(cov / Math.sqrt(varO * varP), 3),
    rmse: round(Math.sqrt(sumErr2 / n), 1),
  };
}

function aucScore(samples: { p: number; y: number }[]): number | null {
  const pos = samples.filter((s) => s.y === 1).length;
  const neg = samples.length - pos;
  if (pos === 0 || neg === 0) return null;
  const sorted = samples.slice().sort((a, b) => a.p - b.p);
  let rankSum = 0;
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1].p === sorted[i].p) j++;
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) if (sorted[k].y === 1) rankSum += avgRank;
    i = j + 1;
  }
  return (rankSum - (pos * (pos + 1)) / 2) / (pos * neg);
}

interface ProbSample { t: number; p: number; y: number }

function probMetrics(samples: ProbSample[], onsets: number[], firstT: number, lastT: number) {
  if (samples.length === 0) return null;
  const positives = samples.filter((s) => s.y === 1).length;
  let brier = 0;
  for (const s of samples) brier += (s.p - s.y) ** 2;
  // Events: onset evaluable if an alert could occur in the 60 min before it.
  const evalOnsets = onsets.filter((T) => T >= firstT + HORIZON_MS && T <= lastT + HORIZON_MS);
  let hits = 0;
  const leads: number[] = [];
  for (const T of evalOnsets) {
    let firstAlert: number | null = null;
    for (const s of samples) {
      if (s.t >= T - HORIZON_MS && s.t < T && s.p >= PRIMARY_THRESHOLD) {
        firstAlert = s.t;
        break;
      }
    }
    if (firstAlert !== null) {
      hits++;
      leads.push((T - firstAlert) / MIN);
    }
  }
  leads.sort((a, b) => a - b);
  // Alert episodes: gap > 30 min starts a new episode; episode is a hit if any alert sample has y=1.
  let episodes = 0;
  let falseEpisodes = 0;
  let inEp = false;
  let epHasTp = false;
  let lastAlertT = -Infinity;
  let alertSamples = 0;
  for (const s of samples) {
    if (s.p >= PRIMARY_THRESHOLD) {
      alertSamples++;
      if (!inEp || s.t - lastAlertT > 30 * MIN) {
        if (inEp && !epHasTp) falseEpisodes++;
        episodes++;
        inEp = true;
        epHasTp = false;
      }
      if (s.y === 1) epHasTp = true;
      lastAlertT = s.t;
    }
  }
  if (inEp && !epHasTp) falseEpisodes++;
  const days = (lastT - firstT + STEP_MS) / DAY;
  return {
    n: samples.length,
    baseRate: round(positives / samples.length),
    auc: round(aucScore(samples)),
    brier: round(brier / samples.length, 4),
    threshold: PRIMARY_THRESHOLD,
    onsets: evalOnsets.length,
    hits,
    hitRate: evalOnsets.length ? round(hits / evalOnsets.length) : null,
    leadMedianMin: leads.length ? round(leads[Math.floor(leads.length / 2)], 1) : null,
    alertSamples,
    alertEpisodes: episodes,
    falseAlertEpisodes: falseEpisodes,
    falseAlertEpisodesPerDay: days > 0 ? round(falseEpisodes / days, 3) : null,
    alertHours: round((alertSamples * 5) / 60, 1),
  };
}

// ---------- Main ----------

async function main() {
  console.log("Lade GFZ Kp ...");
  const kpSeries = await fetchKp();
  const storms = findStorms(kpSeries);
  const aliases = findLegacyAliases(kpSeries, storms);
  const levelCounts = new Map<string, number>();
  for (const s of storms) levelCounts.set(s.level, (levelCounts.get(s.level) ?? 0) + 1);
  console.log(
    `${storms.length} Stürme ab Kp 5- gefunden (${[...levelCounts.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([l, n]) => `${l}: ${n}`)
      .join(", ")})`,
  );

  const overview: unknown[] = [];
  const skipped: { slug: string; reason: string }[] = [];
  let stormNo = 0;

  for (const storm of storms) {
    const { slug, startMs, endMs } = storm;
    stormNo++;
    console.log(`\n=== [${stormNo}/${storms.length}] ${slug} (${storm.level}, Kp max ${kpNotation(storm.kpMax)}) ${storm.dateLabel} ===`);

    // ---- ACE daily files (one day before start through one day after end) ----
    const days: number[] = [];
    for (let d = Math.floor((startMs - DAY) / DAY) * DAY; d <= endMs + DAY; d += DAY) days.push(d);
    const dayResults = await Promise.all(days.map((d) => loadAceDay(d).catch((e) => {
      console.warn(`ACE ${isoDay(d)}: ${e instanceof Error ? e.message : e}`);
      return { mag: [], plasma: [] };
    })));
    const magRows = dayResults.flatMap((r) => r.mag);
    const plasmaRows = dayResults.flatMap((r) => r.plasma);
    const plasmaMap = new Map<number, AcePlasmaRow>();
    for (const p of plasmaRows) plasmaMap.set(p.t, p);

    // ---- Shift ACE to Earth time and bin into 5-min averages ----
    const gridTimes: number[] = [];
    for (let t = Math.floor(startMs / STEP_MS) * STEP_MS; t <= endMs; t += STEP_MS) gridTimes.push(t);
    const nGrid = gridTimes.length;
    const bins = new Map<number, { by: number[]; bz: number[]; v: number[]; n: number[] }>();
    let paired = 0;
    for (const m of magRows) {
      const pl = plasmaMap.get(m.t);
      if (!pl) continue;
      const delaySec = (1.5e9 - 10 * RE) / (Math.max(pl.v, 50) * 1000);
      const tEarth = m.t + delaySec * 1000;
      const bin = Math.floor(tEarth / STEP_MS) * STEP_MS;
      if (bin < gridTimes[0] || bin > gridTimes[nGrid - 1]) continue;
      let b = bins.get(bin);
      if (!b) {
        b = { by: [], bz: [], v: [], n: [] };
        bins.set(bin, b);
      }
      b.by.push(m.by);
      b.bz.push(m.bz);
      b.v.push(pl.v);
      b.n.push(pl.n);
      paired++;
    }
    const avg = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
    const rawBy = new Array<number>(nGrid).fill(NaN);
    const rawBz = new Array<number>(nGrid).fill(NaN);
    const rawV = new Array<number>(nGrid).fill(NaN);
    const rawN = new Array<number>(nGrid).fill(NaN);
    for (let i = 0; i < nGrid; i++) {
      const b = bins.get(gridTimes[i]);
      if (!b || b.by.length === 0) continue;
      rawBy[i] = avg(b.by);
      rawBz[i] = avg(b.bz);
      rawV[i] = avg(b.v);
      rawN[i] = avg(b.n);
    }
    const by = fillForwardLimited(rawBy, 6);
    const bz = fillForwardLimited(rawBz, 6);
    const v = fillForwardLimited(rawV, 6);
    const n = fillForwardLimited(rawN, 6);
    const validBins = rawBy.filter((x) => Number.isFinite(x)).length;
    console.log(`ACE: ${paired} 1-min-Paare, ${validBins}/${nGrid} 5-min-Bins belegt`);
    if (validBins < 0.6 * nGrid) {
      const reason = `zu wenig ACE-Daten (${validBins}/${nGrid} Bins)`;
      console.warn(`UEBERSPRUNGEN ${slug}: ${reason}`);
      skipped.push({ slug, reason });
      continue;
    }

    // ---- Kyoto AL, Dst ----
    const alMap = await fetchKyotoAl(slug, startMs - H, endMs + 2 * H);
    const alObs5 = gridTimes.map((t) => {
      const vals: (number | null)[] = [];
      for (let m = 0; m < 5; m++) vals.push(alMap.get(t + m * MIN) ?? null);
      const m = mean(vals);
      return m === null ? NaN : m;
    });

    // 1-min AL series on [start, end + 1h] for onset detection
    const al1Times: number[] = [];
    const al1: number[] = [];
    for (let t = startMs; t <= endMs + H; t += MIN) {
      al1Times.push(t);
      al1.push(alMap.get(t) ?? NaN);
    }
    const onsetsAll = findOnsets(al1Times, al1);
    const onsets = onsetsAll.filter((t) => t >= startMs && t <= endMs);
    console.log(`Kyoto AL: ${alMap.size} 1-min-Werte, ${onsets.length} Onsets im Fenster`);
    const validAl = alObs5.slice(SPINUP_STEPS).filter((x) => Number.isFinite(x)).length;
    const evalAl = Math.max(1, nGrid - SPINUP_STEPS);
    if (validAl < 0.6 * evalAl) {
      const reason = `zu wenig Kyoto-AL (${validAl}/${evalAl} Werte nach 12 h)`;
      console.warn(`UEBERSPRUNGEN ${slug}: ${reason}`);
      skipped.push({ slug, reason });
      continue;
    }

    const dstMap = await fetchKyotoDst(slug, startMs - DAY, endMs + DAY);
    let dstMin: number | null = null;
    for (const [t, val] of dstMap) {
      if (t >= startMs - 2 * H && t <= endMs + 2 * H) dstMin = dstMin === null ? val : Math.min(dstMin, val);
    }

    const kpInWindow = kpSeries.filter((x) => x.t >= startMs && x.t <= endMs);
    const kpMax = Math.max(...kpInWindow.map((x) => x.kp), storm.kpMax);

    // ---- WINDMI ----
    const swSamples: SolarWindSample[] = gridTimes.map((t, i) => ({
      t,
      by: Number.isFinite(by[i]) ? by[i] : 0,
      bz: Number.isFinite(bz[i]) ? bz[i] : 0,
      v: Number.isFinite(v[i]) ? v[i] : 400,
    }));
    // Only run while inputs are valid; find last valid index
    let lastValid = nGrid - 1;
    while (lastValid > 0 && !(Number.isFinite(by[lastValid]) && Number.isFinite(bz[lastValid]) && Number.isFinite(v[lastValid]))) {
      lastValid--;
    }
    let firstValid = 0;
    while (firstValid < nGrid && !(Number.isFinite(by[firstValid]) && Number.isFinite(bz[firstValid]) && Number.isFinite(v[firstValid]))) {
      firstValid++;
    }
    const usable = swSamples.slice(firstValid, lastValid + 1);
    const sim = simulateWindmi(usable, { dtSeconds: 5, lambdaAL: 3275 });
    // Align model output to grid
    const alModel = new Array<number>(nGrid).fill(NaN);
    for (let i = 0; i < sim.times.length; i++) {
      const idx = Math.round((sim.times[i] - gridTimes[0]) / STEP_MS);
      if (idx >= 0 && idx < nGrid) alModel[idx] = sim.alModel[i];
    }
    const metricsAl = calcAlMetrics(alModel, alObs5, Math.min(SPINUP_STEPS, nGrid - 1));
    console.log("AL-Metriken (nach 12 h):", JSON.stringify(metricsAl));
    if (metricsAl.n < 50 || metricsAl.arv === null || metricsAl.cor === null) {
      const reason = "zu wenige bewertbare AL/Modell-Punkte";
      console.warn(`UEBERSPRUNGEN ${slug}: ${reason}`);
      skipped.push({ slug, reason });
      continue;
    }

    // ---- Probabilistic model ----
    const prob: (number | null)[] = new Array(nGrid).fill(null);
    const probSamples: ProbSample[] = [];
    for (let i = 48; i < nGrid; i++) {
      const slice = [];
      let complete = true;
      for (let j = i - 48; j <= i; j++) {
        if (
          !Number.isFinite(by[j]) ||
          !Number.isFinite(bz[j]) ||
          !Number.isFinite(v[j]) ||
          !Number.isFinite(n[j])
        ) {
          complete = false;
          break;
        }
        slice.push({ t: gridTimes[j], by: by[j], bz: bz[j], v: v[j], n: n[j] });
      }
      if (!complete) continue;
      const r = predictOnsetProbability(slice);
      if (!r) continue;
      prob[i] = +r.probability.toFixed(4);
      // Label: onset in (t, t + 60 min]
      let y = 0;
      for (const T of onsets) {
        if (T > gridTimes[i] && T <= gridTimes[i] + HORIZON_MS) {
          y = 1;
          break;
        }
      }
      // Only include samples whose 60-min target window lies inside the storm window.
      if (gridTimes[i] + HORIZON_MS <= endMs) {
        probSamples.push({ t: gridTimes[i], p: r.probability, y });
      }
    }
    const firstSampleT = probSamples.length ? probSamples[0].t : startMs;
    const lastSampleT = probSamples.length ? probSamples[probSamples.length - 1].t : endMs;
    const metricsProb = probMetrics(probSamples, onsets, firstSampleT, lastSampleT);
    console.log("Wahrscheinlichkeitsmodell:", JSON.stringify(metricsProb));

    // Onset events for the page (hit / miss)
    const onsetEvents = onsets.map((T) => {
      let firstAlert: number | null = null;
      for (const s of probSamples) {
        if (s.t >= T - HORIZON_MS && s.t < T && s.p >= PRIMARY_THRESHOLD) {
          firstAlert = s.t;
          break;
        }
      }
      let maxProbBefore = 0;
      for (const s of probSamples) {
        if (s.t >= T - HORIZON_MS && s.t < T) maxProbBefore = Math.max(maxProbBefore, s.p);
      }
      return {
        time: T,
        detected: firstAlert !== null,
        alertLeadMin: firstAlert !== null ? round((T - firstAlert) / MIN, 1) : null,
        maxProbBefore: round(maxProbBefore, 3),
      };
    });

    // ---- Output ----
    const kpNot = kpNotation(kpMax);
    const detail = {
      slug,
      title: `Sturm vom ${storm.dateLabel}`,
      dateLabel: storm.dateLabel,
      level: storm.level,
      kpMax: round(kpMax, 2),
      kpMaxNotation: kpNot,
      dstMin: dstMin,
      window: {
        start: new Date(gridTimes[0]).toISOString(),
        end: new Date(gridTimes[nGrid - 1]).toISOString(),
        stepMinutes: 5,
      },
      data: {
        solarWind:
          "ACE 1-min real-time (NOAA SWPC Archiv über NASA Solarsoft), auf Erde verschoben mit (1,5e9 m − 10 R_E)/v, 5-min-Mittel",
        al: "WDC Kyoto, min_ae (1-min, vorläufig), 5-min-Mittel",
        dst: "WDC Kyoto, hour_dst (vorläufig)",
        kp: "GFZ Potsdam, Kp (CC BY 4.0)",
        note: "Vorläufige Echtzeitdaten; ACE ist am L1-Punkt, die Zeitverschiebung ist eine Näherung mit der jeweiligen Geschwindigkeit.",
      },
      summary: {
        al: metricsAl,
        prob: metricsProb,
        kpMax: round(kpMax, 2),
        kpMaxNotation: kpNot,
        dstMin,
        onsets: onsets.length,
      },
      onsetEvents,
      series: {
        times: gridTimes,
        by: by.map((x) => (Number.isFinite(x) ? +x.toFixed(2) : null)),
        bz: bz.map((x) => (Number.isFinite(x) ? +x.toFixed(2) : null)),
        v: v.map((x) => (Number.isFinite(x) ? +x.toFixed(1) : null)),
        n: n.map((x) => (Number.isFinite(x) ? +x.toFixed(2) : null)),
        alObs: alObs5.map((x) => (Number.isFinite(x) ? +x.toFixed(1) : null)),
        alModel: alModel.map((x) => (Number.isFinite(x) ? +x.toFixed(1) : null)),
        prob: prob.map((x) => (x === null ? null : x)),
      },
    };
    writeFileSync(join(OUT_DIR, `${slug}.json`), JSON.stringify(detail));
    overview.push({
      slug,
      title: detail.title,
      dateLabel: storm.dateLabel,
      level: storm.level,
      kpMax: detail.kpMax,
      kpMaxNotation: kpNot,
      highSlots: storm.highSlots,
      stormHours: storm.stormHours,
      dstMin,
      alMinObs: metricsAl.minObs,
      alMinModel: metricsAl.minModel,
      arv: metricsAl.arv,
      cor: metricsAl.cor,
      rmse: metricsAl.rmse,
      auc: metricsProb?.auc ?? null,
      brier: metricsProb?.brier ?? null,
      baseRate: metricsProb?.baseRate ?? null,
      onsets: metricsProb?.onsets ?? 0,
      hits: metricsProb?.hits ?? 0,
      hitRate: metricsProb?.hitRate ?? null,
      alertHours: metricsProb?.alertHours ?? null,
      falseAlertEpisodesPerDay: metricsProb?.falseAlertEpisodesPerDay ?? null,
      leadMedianMin: metricsProb?.leadMedianMin ?? null,
    });
    console.log(`geschrieben: ${OUT_DIR}/${slug}.json`);
  }

  const index = {
    generatedAt: new Date().toISOString(),
    title: "Gegenprobe: geomagnetische Stürme G1 bis G5 (Kp ≥ 5−)",
    selection:
      "Alle Stürme seit 2023 mit Kp ≥ 5− (GFZ Kp 4,67; NOAA-Stufen G1 bis G5). Die Stufe ist die höchste Kp-Stufe im Sturm (G1 ≥ 5−, G2 ≥ 6−, G3 ≥ 7−, G4 ≥ 8−, G5 ≥ 9). Kp-Slots mit höchstens 12 h Abstand bilden einen Sturm. Zeitfenster: 24 h vor dem ersten bis 21 h nach dem letzten hohen Kp-Slot. Stürme mit zu wenigen ACE- oder AL-Daten werden übersprungen.",
    method: {
      windmi: "Nominelle WINDMI-Parameter (Mays et al. 2009), gleichgerichtete v·Bs-Kopplung, λ_AL = 3275 A/nT; Metriken nach 12 h Einschwingzeit gegen beobachtetes AL (5-min-Mittel).",
      probabilistic: `Wahrscheinlichkeitsmodell ${PROB_MODEL.version} (unverändert), Schwelle 0,5, Onsets nach Newell & Gjerloev (2011) aus 1-min-AL; label = Onset in den nächsten 60 min.`,
      solarWind: "ACE 1-min (L1) + (1,5e9 m − 10 R_E)/v, 5-min-Mittel; keine OMNI-Korrektur.",
      caveat:
        "Echtzeitdaten (vorläufig); ACE statt OMNI, Zeitverschiebung genähert. Die Stürme liegen außerhalb des Trainingszeitraums 2001–2019; die Stürme 2023–2024 fallen in den Testzeitraum 2022–2024, die von 2025–2026 liegen danach. Bei schwachen Stürmen (G1, G2) ist die AL-Schwankung im Fenster klein; ARV und Korrelation sind deshalb weniger stabil als bei starken Stürmen.",
    },
    skipped,
    aliases,
    storms: overview,
  };
  writeFileSync(join(OUT_DIR, "index.json"), JSON.stringify(index, null, 2) + "\n");
  if (aliases.length) console.log(`Weiterleitungen: ${aliases.map((a) => `${a.from}→${a.to}`).join(", ")}`);
  console.log(`\nIndex geschrieben: ${OUT_DIR}/index.json (${overview.length} Stürme, ${skipped.length} übersprungen)`);
  if (skipped.length) console.log(`Übersprungen: ${skipped.map((s) => `${s.slug} (${s.reason})`).join("; ")}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
