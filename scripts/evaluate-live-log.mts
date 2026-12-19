/**
 * Evaluate the operational live-forecast log against OMNI data.
 *
 * Input: JSONL log written by scripts/live-forecast-log.mts. Each line has the
 * L1 bin time `bin` and the predicted probability `p` for a substorm onset in
 * the 60 minutes after the solar wind reaches Earth. The Earth reference time
 * is tEarth = bin + delayMinutes (the estimated L1 -> Earth travel time stored
 * with the prediction), rounded to the nearest minute.
 *
 * OMNI data (NASA CDAWeb HAPI, downloaded per year and cached):
 *   OMNI_HRO_5MIN  BY_GSM,BZ_GSM,flow_speed,Vx,proton_density,T,AL_INDEX
 *   OMNI_HRO_1MIN  AL_INDEX  (AL onsets, Newell & Gjerloev 2011 criteria)
 * With --omni-dir DIR, existing DIR/omni_YYYY.csv and DIR/al1m_YYYY.csv are
 * used instead (same format as the HAPI CSV downloads).
 *
 * Label: y = 1 if an AL onset lies in (tEarth, tEarth + 60 min]. Only
 * predictions whose target window is covered by OMNI data are used: the
 * OMNI 5-min series must start at or before tEarth and extend to at least
 * tEarth + 60 min, and the 1-min AL series must extend to at least
 * tEarth + 90 min (onset detection uses 30 min after the onset).
 *
 * Metrics match scripts/validate-live.mjs: ROC-AUC, Brier, TPR, FPR,
 * precision, TSS, alert hours, event hit rate (onset has >= 1 alert in the
 * 60 min before), median lead time, alert episodes and false-alarm episodes
 * per day. Thresholds 0.2-0.6 are reported; the primary threshold is 0.5.
 *
 * Output: public/data/validation-live-operational.json. If fewer than 12
 * predictions are available, the script writes status "too_few_predictions"
 * and exits with code 0.
 *
 * Run:
 *   node --experimental-strip-types scripts/evaluate-live-log.mts \
 *     [--log live_predictions.jsonl] [--omni-dir /tmp/omni] \
 *     [--cache /tmp/omni-live-log] [--out public/data/validation-live-operational.json] \
 *     [--all-models]
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { PROB_MODEL } from "../src/lib/probabilistic.ts";

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const LOG_FILE = arg("log", "live_predictions.jsonl");
const OUT = arg("out", "public/data/validation-live-operational.json");
const CACHE_DIR = arg("cache", "/tmp/omni-live-log");
const OMNI_DIR = arg("omni-dir", "");
const ALL_MODELS = process.argv.includes("--all-models");
const PRIMARY_THRESHOLD = 0.5;
const THRESHOLDS = [0.2, 0.3, 0.4, 0.5, 0.6];
const HORIZON_MS = 60 * 60 * 1000;
const MIN_PREDICTIONS = 12;

const clean = (x: number, fill: number, max: number) =>
  Number.isFinite(x) && x !== fill && Math.abs(x) < max ? x : NaN;

function round(x: number | null, d = 4): number | null {
  if (x === null || !Number.isFinite(x)) return null;
  const f = 10 ** d;
  return Math.round(x * f) / f;
}

function readCsv(path: string, ncols: number): { t: number; vals: number[] }[] {
  const lines = readFileSync(path, "utf8").trim().split(/\r?\n/);
  const out: { t: number; vals: number[] }[] = [];
  for (const l of lines) {
    const p = l.split(",");
    const t = Date.parse(p[0]);
    if (!Number.isFinite(t)) continue;
    const vals: number[] = [];
    for (let c = 1; c < ncols; c++) vals.push(p[c] === "" || p[c] === undefined ? NaN : Number(p[c]));
    out.push({ t, vals });
  }
  return out;
}

async function ensureOmniFile(year: number, kind: "omni" | "al1m"): Promise<string> {
  const name = kind === "omni" ? `omni_${year}.csv` : `al1m_${year}.csv`;
  if (OMNI_DIR) {
    const p = join(OMNI_DIR, name);
    if (existsSync(p)) return p;
    throw new Error(`Datei fehlt: ${p}`);
  }
  const path = join(CACHE_DIR, name);
  if (existsSync(path) && statSync(path).size > 1000) return path;
  const id = kind === "omni" ? "OMNI_HRO_5MIN" : "OMNI_HRO_1MIN";
  const params = kind === "omni" ? "BY_GSM,BZ_GSM,flow_speed,Vx,proton_density,T,AL_INDEX" : "AL_INDEX";
  const last = kind === "omni" ? "23:55" : "23:59";
  const url =
    `https://cdaweb.gsfc.nasa.gov/hapi/data?id=${id}` +
    `&time.min=${year}-01-01T00:00:00Z&time.max=${year}-12-31T${last}:00Z` +
    `&parameters=${params}`;
  console.log(`Lade ${id} ${year} ...`);
  const res = await fetch(url, { signal: AbortSignal.timeout(240_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} für ${url}`);
  const text = await res.text();
  if (!text.includes(`${year}-`)) throw new Error(`Unerwartete OMNI-Antwort für ${year}`);
  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(path, text);
  return path;
}

/** Newell & Gjerloev (2011) onset criteria on 1-min AL (identical to validate-live.mjs). */
function findOnsets(t1: number[], al: number[]): number[] {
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
        const t = t1[i];
        if (t - last >= 30 * 60 * 1000) {
          onsets.push(t);
          last = t;
        }
      }
    }
  }
  return onsets;
}

interface Sample {
  t: number; // Earth reference time (ms UTC)
  bin: number; // L1 bin time
  p: number;
  y: number;
}

function auc(samples: Sample[]): number {
  const pairs = samples.map((s) => ({ score: s.p, y: s.y })).sort((a, b) => a.score - b.score);
  let rankSum = 0;
  let i = 0;
  let pos = 0;
  let neg = 0;
  while (i < pairs.length) {
    let j = i;
    while (j < pairs.length && pairs[j].score === pairs[i].score) j++;
    const avgRank = (i + 1 + j) / 2;
    for (let k = i; k < j; k++) {
      if (pairs[k].y === 1) {
        rankSum += avgRank;
        pos++;
      } else neg++;
    }
    i = j;
  }
  if (pos === 0 || neg === 0) return NaN;
  return (rankSum - (pos * (pos + 1)) / 2) / (pos * neg);
}

function quantile(sorted: number[], q: number): number | null {
  if (sorted.length === 0) return null;
  const idx = (sorted.length - 1) * q;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function thresholdMetrics(samples: Sample[], thr: number) {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  for (const s of samples) {
    const alert = s.p >= thr;
    if (s.y === 1) {
      if (alert) tp++;
      else fn++;
    } else if (alert) fp++;
    else tn++;
  }
  const recall = tp + fn > 0 ? tp / (tp + fn) : null;
  const fpr = fp + tn > 0 ? fp / (fp + tn) : null;
  const precision = tp + fp > 0 ? tp / (tp + fp) : null;
  return {
    threshold: thr,
    tp,
    fp,
    tn,
    fn,
    tpr: round(recall),
    fpr: round(fpr),
    precision: round(precision),
    falseDiscoveryRate: precision === null ? null : round(1 - precision),
    tss: recall === null || fpr === null ? null : round(recall - fpr),
    alertSamples: tp + fp,
    alertHours: round(((tp + fp) * 5) / 60, 1),
  };
}

function eventStats(samples: Sample[], onsets: number[], thr: number) {
  const firstT = samples[0].t;
  const lastT = samples[samples.length - 1].t;
  const periodStart = firstT;
  const periodEnd = lastT + HORIZON_MS;
  const evalOnsets = onsets.filter((t) => t >= firstT + HORIZON_MS && t <= periodEnd);
  const leads: number[] = [];
  const nearestLeads: number[] = [];
  let hits = 0;
  let cursor = 0;
  for (const T of evalOnsets) {
    const from = T - HORIZON_MS;
    while (cursor < samples.length && samples[cursor].t < from) cursor++;
    let i = cursor;
    let firstAlert: number | null = null;
    let lastAlert: number | null = null;
    while (i < samples.length && samples[i].t < T) {
      if (samples[i].p >= thr) {
        if (firstAlert === null) firstAlert = samples[i].t;
        lastAlert = samples[i].t;
      }
      i++;
    }
    if (firstAlert !== null && lastAlert !== null) {
      hits++;
      leads.push((T - firstAlert) / 60000);
      nearestLeads.push((T - lastAlert) / 60000);
    }
  }
  leads.sort((a, b) => a - b);
  nearestLeads.sort((a, b) => a - b);

  let episodes = 0;
  let falseEpisodes = 0;
  let inEp = false;
  let epHasTp = false;
  let lastAlertT = -Infinity;
  for (const s of samples) {
    if (s.p >= thr) {
      if (!inEp || s.t - lastAlertT > 30 * 60 * 1000) {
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
  const days = (periodEnd - periodStart) / 86400000;

  return {
    threshold: thr,
    evaluableOnsets: evalOnsets.length,
    hits,
    misses: evalOnsets.length - hits,
    hitRate: evalOnsets.length ? round(hits / evalOnsets.length) : null,
    leadMedianMin: round(quantile(leads, 0.5), 1),
    leadMeanMin: leads.length
      ? round(leads.reduce((a, b) => a + b, 0) / leads.length, 1)
      : null,
    nearestLeadMedianMin: round(quantile(nearestLeads, 0.5), 1),
    alertEpisodes: episodes,
    falseAlertEpisodes: falseEpisodes,
    falseAlertEpisodesPerDay: days > 0 ? round(falseEpisodes / days, 3) : null,
    alertEpisodesHitRate: episodes ? round((episodes - falseEpisodes) / episodes) : null,
  };
}

function evaluate(samples: Sample[], onsets: number[]) {
  let brier = 0;
  let positives = 0;
  for (const s of samples) {
    brier += (s.p - s.y) ** 2;
    if (s.y === 1) positives++;
  }
  return {
    n: samples.length,
    positives,
    baseRate: round(positives / samples.length),
    auc: round(auc(samples)),
    brier: round(brier / samples.length),
    atPrimaryThreshold: {
      ...thresholdMetrics(samples, PRIMARY_THRESHOLD),
      events: eventStats(samples, onsets, PRIMARY_THRESHOLD),
    },
  };
}

interface LogRecord {
  bin: string;
  loggedAt?: string;
  p: number;
  percent?: number;
  delayMinutes?: number | null;
  modelVersion?: string;
}

async function main() {
  if (!existsSync(LOG_FILE)) throw new Error(`Log-Datei fehlt: ${LOG_FILE}`);
  const rawLines = readFileSync(LOG_FILE, "utf8").split(/\r?\n/).filter((l) => l.trim() !== "");
  const log: { counts: Record<string, number>; records: LogRecord[] } = {
    counts: { lines: rawLines.length, invalid: 0, duplicates: 0, otherModel: 0, incomplete: 0 },
    records: [],
  };
  const seen = new Set<number>();
  const modelVersions = new Set<string>();
  for (const line of rawLines) {
    let obj: LogRecord;
    try {
      obj = JSON.parse(line) as LogRecord;
    } catch {
      log.counts.invalid++;
      continue;
    }
    const bin = Date.parse(obj.bin);
    if (!Number.isFinite(bin) || typeof obj.p !== "number" || !Number.isFinite(obj.p)) {
      log.counts.invalid++;
      continue;
    }
    if (typeof obj.modelVersion === "string") modelVersions.add(obj.modelVersion);
    if (!ALL_MODELS && obj.modelVersion !== PROB_MODEL.version) {
      log.counts.otherModel++;
      continue;
    }
    if (seen.has(bin)) {
      log.counts.duplicates++;
      continue;
    }
    seen.add(bin);
    if (obj.delayMinutes === null || obj.delayMinutes === undefined || !Number.isFinite(obj.delayMinutes)) {
      log.counts.incomplete++;
      continue;
    }
    log.records.push({ ...obj, bin: obj.bin, p: obj.p, delayMinutes: obj.delayMinutes });
  }
  const records = log.records.sort((a, b) => Date.parse(a.bin) - Date.parse(b.bin));

  if (records.length === 0) {
    const outEmpty = {
      generatedAt: new Date().toISOString(),
      status: "too_few_predictions",
      description:
        "Operative Prüfung der Live-Vorhersage gegen AL-Onsets (OMNI). Noch keine auswertbaren Protokolleinträge.",
      model: { version: PROB_MODEL.version, training: PROB_MODEL.training },
      log: {
        file: LOG_FILE,
        lines: log.counts.lines,
        used: 0,
        invalid: log.counts.invalid,
        duplicates: log.counts.duplicates,
        otherModel: log.counts.otherModel,
        incomplete: log.counts.incomplete,
        modelVersions: Array.from(modelVersions),
      },
      summary: null,
      thresholdSweep: [],
      byMonth: [],
    };
    mkdirSync(dirname(OUT), { recursive: true });
    writeFileSync(OUT, JSON.stringify(outEmpty, null, 2) + "\n");
    console.log(`Zu wenige Protokolleinträge (${records.length}); geschrieben: ${OUT}`);
    return;
  }

  // Earth reference time: L1 bin + estimated travel time, rounded to the nearest minute.
  const earth = records.map((r) => {
    const bin = Date.parse(r.bin);
    const delayMs = Math.round((r.delayMinutes as number)) * 60_000;
    return { bin, t: Math.round((bin + delayMs) / 60_000) * 60_000, p: r.p };
  });
  const minYear = new Date(earth[0].bin).getUTCFullYear();
  const maxYear = new Date(earth[earth.length - 1].bin + 3 * 3600_000).getUTCFullYear();

  const omniTimes: number[] = [];
  const alTimes: number[] = [];
  const onsets: number[] = [];
  for (let year = minYear; year <= maxYear; year++) {
    const omniPath = await ensureOmniFile(year, "omni");
    const omni = readCsv(omniPath, 8);
    for (const r of omni) omniTimes.push(r.t);
    const alPath = await ensureOmniFile(year, "al1m");
    const alRows = readCsv(alPath, 2);
    const t1 = alRows.map((r) => r.t);
    const al = alRows.map((r) => clean(r.vals[0], 99999, 9999));
    for (const t of t1) alTimes.push(t);
    onsets.push(...findOnsets(t1, al));
  }
  omniTimes.sort((a, b) => a - b);
  alTimes.sort((a, b) => a - b);
  onsets.sort((a, b) => a - b);

  function hasRowInRange(times: number[], lo: number, hi: number): boolean {
    let l = 0;
    let r = times.length;
    while (l < r) {
      const m = (l + r) >> 1;
      if (times[m] < lo) l = m + 1;
      else r = m;
    }
    return l < times.length && times[l] <= hi;
  }

  function covered(tEarth: number): boolean {
    const tEnd = tEarth + HORIZON_MS;
    // OMNI 5-min rows at the start and at the end of the 60-min target window,
    // and 1-min AL rows through 30 min after the window end for onset detection.
    return (
      hasRowInRange(omniTimes, tEarth, tEarth + 10 * 60_000) &&
      hasRowInRange(omniTimes, tEnd - 10 * 60_000, tEnd) &&
      hasRowInRange(alTimes, tEarth, tEarth + 10 * 60_000) &&
      hasRowInRange(alTimes, tEnd, tEnd + 30 * 60_000)
    );
  }

  const valid = earth.filter((e) => Number.isFinite(e.p) && covered(e.t));
  const droppedNoCoverage = earth.length - valid.length;

  const samples: Sample[] = valid.map((e) => {
    let j = onsets.findIndex((o) => o > e.t);
    if (j < 0) j = onsets.length;
    const y = j < onsets.length && onsets[j] <= e.t + HORIZON_MS ? 1 : 0;
    return { t: e.t, bin: e.bin, p: e.p, y };
  });

  const tooFew = samples.length < MIN_PREDICTIONS;
  const status = tooFew ? "too_few_predictions" : "ok";

  const periodStart = samples.length ? samples[0].t : null;
  const periodEnd = samples.length ? samples[samples.length - 1].t + HORIZON_MS : null;
  const spanDays =
    periodStart !== null && periodEnd !== null ? (periodEnd - periodStart) / 86400000 : 0;
  const expectedBins = Math.floor((periodEnd !== null && periodStart !== null ? periodEnd - periodStart - HORIZON_MS : 0) / 300_000) + 1;

  let summary = null;
  let sweep: unknown[] = [];
  const byMonth: unknown[] = [];
  if (!tooFew) {
    summary = evaluate(samples, onsets);
    sweep = THRESHOLDS.map((thr) => ({
      ...thresholdMetrics(samples, thr),
      events: eventStats(samples, onsets, thr),
    }));
    const months = new Map<string, Sample[]>();
    for (const s of samples) {
      const key = new Date(s.t).toISOString().slice(0, 7);
      const arr = months.get(key) ?? [];
      arr.push(s);
      months.set(key, arr);
    }
    for (const [month, arr] of Array.from(months.entries()).sort()) {
      byMonth.push({ month, ...evaluate(arr, onsets) });
    }
  }

  const out = {
    generatedAt: new Date().toISOString(),
    status,
    description:
      "Operative Prüfung: Protokollierte Live-Vorhersagen (L1) gegen AL-Onsets (OMNI 1-min, Newell & Gjerloev 2011). Erdezeit = L1-Bin + geschätzte Laufzeit; OMNI ist auf die Magnetopause verschoben.",
    model: {
      version: PROB_MODEL.version,
      training: PROB_MODEL.training,
    },
    method: {
      probability: "Logistische Regression, Merkmale wie src/lib/probabilistic.ts (4 h Vorgeschichte)",
      referenceTime:
        "Erdezeit = L1-Bin + beim Abruf gespeicherte Laufzeit (delayMinutes), auf volle Minuten gerundet",
      alOnsets: "Newell & Gjerloev (2011) Kriterien auf 1-min-AL (OMNI_HRO_1MIN, WDC Kyoto)",
      horizonMinutes: 60,
      primaryThreshold: PRIMARY_THRESHOLD,
      thresholds: THRESHOLDS,
      omniCoverage:
        "Nur Vorhersagen, deren 60-Minuten-Fenster vollständig von OMNI-5-min-Daten abgedeckt ist (AL: 30 min Nachlauf für die Onset-Erkennung).",
    },
    log: {
      file: LOG_FILE,
      lines: log.counts.lines,
      used: samples.length,
      invalid: log.counts.invalid,
      duplicates: log.counts.duplicates,
      otherModel: log.counts.otherModel,
      incomplete: log.counts.incomplete,
      droppedNoCoverage,
      modelVersions: Array.from(modelVersions),
    },
    period: {
      start: periodStart !== null ? new Date(periodStart).toISOString() : null,
      end: periodEnd !== null ? new Date(periodEnd).toISOString() : null,
      days: round(spanDays, 1),
    },
    coverage: {
      expectedBins: expectedBins > 0 ? expectedBins : 0,
      loggedBins: samples.length,
      fraction: expectedBins > 0 ? round(samples.length / expectedBins, 3) : null,
    },
    summary,
    thresholdSweep: sweep,
    byMonth,
  };

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
  console.log(`geschrieben: ${OUT} (status=${status}, n=${samples.length}, Tage=${round(spanDays, 1)})`);
  if (summary) {
    console.log("Summary:", JSON.stringify(summary));
  }
}

main().catch((e) => {
  console.error("Auswertung fehlgeschlagen:", e);
  process.exit(1);
});
