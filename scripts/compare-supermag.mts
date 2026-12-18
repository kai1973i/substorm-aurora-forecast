/**
 * Phase 1 comparison: solar-wind-only baseline vs. models with SuperMAG
 * magnetometer features.
 *
 * Train: 2001 (OMNI 5-min, AL onsets as in scripts/train-probabilistic.mjs).
 * Test:  2002-2004 out of sample, against AL and SuperMAG Newell onset lists.
 *
 * Variants (feature blocks are nested):
 *   A  baseline: 10 solar-wind features (same as the live app)
 *   B  A + SML/SMU/SME level, trends and 30/60/180-min means
 *   C  B + SML/SMU/SME in MLT sectors (night, dusk, dawn, day)
 *   D  C + WINDMI model-AL and residual SML - WINDMI AL
 *
 * Data in DIR (default /tmp/omni):
 *   omni_YYYY.csv, al1m_YYYY.csv, sml_newell_YYYY.txt (existing scripts)
 *   supermag_5min_YYYY.csv (from scripts/fetch-supermag.mjs)
 *
 * Run:
 *   node --experimental-strip-types scripts/compare-supermag.mts /tmp/omni
 * Writes public/data/validation-supermag.json
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname } from "node:path";
import { simulateWindmi } from "../src/lib/windmi.ts";

const DIR = process.argv[2] ?? "/tmp/omni";
const OUT = "public/data/validation-supermag.json";
const YEARS = [2001, 2002, 2003, 2004];
const TEST_YEARS = [2002, 2003, 2004];
const HORIZON_MS = 60 * 60 * 1000;
const PRIMARY_THRESHOLD = 0.5;
const THRESHOLDS = [0.2, 0.3, 0.4, 0.5, 0.6];
const WINDMI_WARMUP_MS = 12 * 3600 * 1000;

const BASE_NAMES = [
  "newell_30",
  "newell_60",
  "newell_120",
  "newell_240",
  "bz_south_60",
  "bz_south_180",
  "v_60",
  "logn_60",
  "newell_trend",
  "bt_60",
];
const B_NAMES = [
  "sml_now",
  "sml_30",
  "sml_60",
  "sml_180",
  "smu_60",
  "sme_60",
  "sml_trend_30",
];
const C_NAMES = [
  "sml_night_60",
  "sml_dusk_60",
  "sml_dawn_60",
  "sml_day_60",
  "sml_night_minus_day_60",
];
const D_NAMES = ["windmi_al", "sml_minus_windmi_al"];
const ALL_NAMES = [...BASE_NAMES, ...B_NAMES, ...C_NAMES, ...D_NAMES];
const VARIANT_DIM = { A: 10, B: 17, C: 22, D: 24 };

const clean = (x, fill, max) =>
  Number.isFinite(x) && x !== fill && Math.abs(x) < max ? x : NaN;

function readCsv(path, ncols) {
  const lines = readFileSync(path, "utf8").trim().split(/\r?\n/);
  return lines.map((l) => {
    const p = l.split(",");
    const t = Date.parse(p[0]);
    const vals = [];
    for (let c = 1; c < ncols; c++) vals.push(p[c] === "" ? NaN : Number(p[c]));
    return { t, vals };
  });
}

function loadOmniYear(year) {
  // 5-min data: time,BY,BZ,v,Vx,n,T,AL
  const rows = readCsv(`${DIR}/omni_${year}.csv`, 8).map((r) => ({
    t: r.t,
    by: clean(r.vals[0], 9999.99, 9999),
    bz: clean(r.vals[1], 9999.99, 9999),
    v: clean(r.vals[2], 99999.9, 9999),
    vx: clean(r.vals[3], 99999.9, 9999),
    n: clean(r.vals[4], 999.99, 999),
    al: clean(r.vals[7], 99999, 9999),
  }));
  const al1mRows = readCsv(`${DIR}/al1m_${year}.csv`, 2);
  const al1 = al1mRows.map((r) => clean(r.vals[0], 99999, 9999));
  const t1 = al1mRows.map((r) => r.t);
  return { rows, al1, t1 };
}

function loadSupermagYear(year) {
  const path = `${DIR}/supermag_5min_${year}.csv`;
  if (!existsSync(path)) throw new Error(`Fehlt: ${path} (zuerst scripts/fetch-supermag.mjs ausführen)`);
  const lines = readFileSync(path, "utf8").trim().split(/\r?\n/);
  const header = lines[0].split(",");
  const idx = Object.fromEntries(header.map((h, i) => [h, i]));
  const map = new Map();
  for (let k = 1; k < lines.length; k++) {
    const p = lines[k].split(",");
    const t = Number(p[idx.t_ms]);
    const num = (name) => {
      const s = p[idx[name]];
      return s === "" ? NaN : Number(s);
    };
    map.set(t, {
      sml: num("sml"),
      smu: num("smu"),
      sme: num("sme"),
      sml_mlt: num("sml_mlt"),
      smu_mlt: num("smu_mlt"),
      nsta: num("nsta"),
      sml_night: num("sml_night"),
      sml_dusk: num("sml_dusk"),
      sml_dawn: num("sml_dawn"),
      sml_day: num("sml_day"),
      sme_night: num("sme_night"),
      sml_night_min: num("sml_night_min"),
    });
  }
  return map;
}

/** Newell & Gjerloev (2011) onset criteria on 1-min AL. */
function findOnsets(t1, al) {
  const onsets = [];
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

function parseSmlOnsets(year) {
  const lines = readFileSync(`${DIR}/sml_newell_${year}.txt`, "utf8").split(/\r?\n/);
  const onsets = [];
  for (const line of lines) {
    const p = line.trim().split(/\s+/);
    if (p.length < 5 || !/^\d{4}$/.test(p[0])) continue;
    const y = Number(p[0]);
    if (y !== year) continue;
    onsets.push(Date.UTC(y, Number(p[1]) - 1, Number(p[2]), Number(p[3]), Number(p[4])));
  }
  return onsets.sort((a, b) => a - b);
}

// ----- Baseline feature helpers (identical to training / live scripts) -----
function newell(by, bz, v) {
  const speed = Math.max(Math.abs(v), 1);
  const bt = Math.hypot(by, bz);
  if (!(bt > 0)) return NaN;
  const s = Math.max(0, Math.sin(Math.atan2(by, bz) / 2));
  return Math.pow(speed, 4 / 3) * Math.pow(bt, 2 / 3) * Math.pow(s, 8 / 3);
}

function fillForward(arr) {
  const out = arr.slice();
  let last = NaN;
  for (let i = 0; i < out.length; i++) {
    if (Number.isFinite(out[i])) last = out[i];
    else out[i] = last;
  }
  return out;
}

function mean(a, from, to) {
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

function buildBaseArrays(rows) {
  const by = fillForward(rows.map((r) => r.by));
  const bz = fillForward(rows.map((r) => r.bz));
  const v = fillForward(rows.map((r) => r.v));
  const n = fillForward(rows.map((r) => r.n));
  return {
    by,
    bz,
    v,
    n,
    N: rows.map((_, i) => newell(by[i], bz[i], v[i])),
    bs: rows.map((_, i) => Math.max(0, -bz[i])),
    bt: rows.map((_, i) => Math.hypot(by[i], bz[i])),
    ln: n.map((x) => Math.log10(Math.max(x, 0.01))),
  };
}

function baseFeaturesAt(a, i) {
  return [
    mean(a.N, i - 5, i + 1),
    mean(a.N, i - 11, i + 1),
    mean(a.N, i - 23, i + 1),
    mean(a.N, i - 47, i + 1),
    mean(a.bs, i - 11, i + 1),
    mean(a.bs, i - 35, i + 1),
    mean(a.v, i - 11, i + 1) / 100,
    mean(a.ln, i - 11, i + 1),
    mean(a.N, i - 5, i + 1) - mean(a.N, i - 17, i - 6),
    mean(a.bt, i - 11, i + 1),
  ];
}

// ----- WINDMI model AL for variant D -----
function buildWindmiAl(rowsByYear) {
  // One continuous run from 2001-01-01; first 12 h are warm-up.
  const all = [];
  for (const year of YEARS) {
    const r = rowsByYear[year].rows;
    const a = buildBaseArrays(r);
    for (let i = 0; i < r.length; i++) {
      all.push({ t: r[i].t, by: a.by[i], bz: a.bz[i], v: a.v[i] });
    }
  }
  // Replace any remaining non-finite values with the nearest finite value.
  let last = { by: 0, bz: 0, v: 400 };
  for (const x of all) {
    if (Number.isFinite(x.by)) last.by = x.by;
    else x.by = last.by;
    if (Number.isFinite(x.bz)) last.bz = x.bz;
    else x.bz = last.bz;
    if (Number.isFinite(x.v)) last.v = x.v;
    else x.v = last.v;
  }
  const sim = simulateWindmi(all, { dtSeconds: 5, lambdaAL: 3275 });
  const map = new Map();
  const firstT = all[0].t;
  for (let i = 0; i < sim.times.length; i++) {
    map.set(sim.times[i], sim.times[i] - firstT >= WINDMI_WARMUP_MS ? sim.alModel[i] : NaN);
  }
  return map;
}

// ----- Sample builders -----
function buildSamples(rows, smMap, windmiAl) {
  const a = buildBaseArrays(rows);
  const sml = rows.map((r) => smMap.get(r.t)?.sml ?? NaN);
  const smu = rows.map((r) => smMap.get(r.t)?.smu ?? NaN);
  const sme = rows.map((r) => smMap.get(r.t)?.sme ?? NaN);
  const night = rows.map((r) => smMap.get(r.t)?.sml_night ?? NaN);
  const dusk = rows.map((r) => smMap.get(r.t)?.sml_dusk ?? NaN);
  const dawn = rows.map((r) => smMap.get(r.t)?.sml_dawn ?? NaN);
  const day = rows.map((r) => smMap.get(r.t)?.sml_day ?? NaN);
  const al = rows.map((r) => windmiAl.get(r.t) ?? NaN);
  const samples = [];
  for (let i = 48; i < rows.length; i++) {
    const t = rows[i].t;
    const base = baseFeaturesAt(a, i);
    if (base.some((x) => !Number.isFinite(x))) continue;
    const bn = [
      sml[i],
      mean(sml, i - 5, i + 1),
      mean(sml, i - 11, i + 1),
      mean(sml, i - 35, i + 1),
      mean(smu, i - 11, i + 1),
      mean(sme, i - 11, i + 1),
      mean(sml, i - 2, i + 1) - mean(sml, i - 5, i - 2),
    ];
    const cn0 = mean(night, i - 11, i + 1);
    const cd0 = mean(day, i - 11, i + 1);
    const cn = [
      cn0,
      mean(dusk, i - 11, i + 1),
      mean(dawn, i - 11, i + 1),
      cd0,
      cn0 - cd0,
    ];
    const wn = [al[i], sml[i] - al[i]];
    samples.push({ t, features: [...base, ...bn, ...cn, ...wn] });
  }
  return samples;
}

function labelSamples(samples, onsets, key) {
  let j = 0;
  for (const s of samples) {
    while (j < onsets.length && onsets[j] <= s.t) j++;
    s[key] = j < onsets.length && onsets[j] <= s.t + HORIZON_MS ? 1 : 0;
  }
}

// ----- Logistic regression (same settings as existing training) -----
function sigmoid(z) {
  return 1 / (1 + Math.exp(-z));
}

function computeStats(samples, dim) {
  const meanV = new Array(dim).fill(0);
  const std = new Array(dim).fill(0);
  for (const s of samples) for (let i = 0; i < dim; i++) meanV[i] += s.features[i];
  for (let i = 0; i < dim; i++) meanV[i] /= samples.length;
  for (const s of samples)
    for (let i = 0; i < dim; i++) std[i] += (s.features[i] - meanV[i]) ** 2;
  for (let i = 0; i < dim; i++) std[i] = Math.sqrt(std[i] / samples.length) || 1;
  return { mean: meanV, std };
}

function trainLogistic(samples, dim, key, stats, { l2 = 1e-3, lr = 0.5, epochs = 1500 } = {}) {
  const w = new Array(dim).fill(0);
  let b = 0;
  const n = samples.length;
  const xs = samples.map((s) => s.features.slice(0, dim).map((v, i) => (v - stats.mean[i]) / stats.std[i]));
  const ys = samples.map((s) => s[key]);
  for (let ep = 0; ep < epochs; ep++) {
    const gw = new Array(dim).fill(0);
    let gb = 0;
    for (let k = 0; k < n; k++) {
      let z = b;
      const x = xs[k];
      for (let i = 0; i < dim; i++) z += w[i] * x[i];
      const err = sigmoid(z) - ys[k];
      for (let i = 0; i < dim; i++) gw[i] += err * x[i];
      gb += err;
    }
    for (let i = 0; i < dim; i++) w[i] -= lr * (gw[i] / n + l2 * w[i]);
    b -= lr * (gb / n);
  }
  return { w, b };
}

function predict(s, dim, model) {
  let z = model.b;
  for (let i = 0; i < dim; i++) {
    const x = (s.features[i] - model.mean[i]) / model.std[i];
    z += model.w[i] * x;
  }
  return sigmoid(z);
}

function scoreSamples(samples, dim, model) {
  return samples.map((s) => predict(s, dim, model));
}

// ----- Metrics -----
function quantile(sorted, q) {
  if (sorted.length === 0) return null;
  const idx = (sorted.length - 1) * q;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function round(x, d = 4) {
  if (x === null || !Number.isFinite(x)) return null;
  const f = 10 ** d;
  return Math.round(x * f) / f;
}

function auc(samples, scores, key) {
  const pairs = samples.map((s, i) => ({ score: scores[i], y: s[key] })).sort((a, b) => a.score - b.score);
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

function thresholdMetrics(scores, samples, key, thr) {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  for (let i = 0; i < samples.length; i++) {
    const alert = scores[i] >= thr;
    if (samples[i][key] === 1) {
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

function eventStats(scores, samples, onsets, key, thr, periodStart, periodEnd) {
  const firstT = samples[0].t;
  const evalOnsets = onsets.filter(
    (t) => t >= Math.max(periodStart + HORIZON_MS, firstT + HORIZON_MS) && t <= periodEnd,
  );
  const leads = [];
  const nearestLeads = [];
  let hits = 0;
  let hitsLead15 = 0;
  let cursor = 0;
  for (const T of evalOnsets) {
    const from = T - HORIZON_MS;
    while (cursor < samples.length && samples[cursor].t < from) cursor++;
    let i = cursor;
    let firstAlert = null;
    let lastAlert = null;
    let hasLead15 = false;
    while (i < samples.length && samples[i].t < T) {
      if (scores[i] >= thr) {
        if (firstAlert === null) firstAlert = samples[i].t;
        lastAlert = samples[i].t;
        if (T - samples[i].t >= 15 * 60 * 1000) hasLead15 = true;
      }
      i++;
    }
    if (firstAlert !== null) {
      hits++;
      if (hasLead15) hitsLead15++;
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
  for (let i = 0; i < samples.length; i++) {
    if (scores[i] >= thr) {
      if (!inEp || samples[i].t - lastAlertT > 30 * 60 * 1000) {
        if (inEp && !epHasTp) falseEpisodes++;
        episodes++;
        inEp = true;
        epHasTp = false;
      }
      if (samples[i][key] === 1) epHasTp = true;
      lastAlertT = samples[i].t;
    }
  }
  if (inEp && !epHasTp) falseEpisodes++;
  const days = (periodEnd - Math.max(periodStart, firstT)) / 86400000;

  return {
    threshold: thr,
    evaluableOnsets: evalOnsets.length,
    hits,
    misses: evalOnsets.length - hits,
    hitRate: evalOnsets.length ? round(hits / evalOnsets.length) : null,
    hitsLead15Min: hitsLead15,
    hitRateLead15Min: evalOnsets.length ? round(hitsLead15 / evalOnsets.length) : null,
    leadMedianMin: round(quantile(leads, 0.5), 1),
    leadMeanMin: leads.length ? round(leads.reduce((a, b) => a + b, 0) / leads.length, 1) : null,
    leadP25Min: round(quantile(leads, 0.25), 1),
    leadP75Min: round(quantile(leads, 0.75), 1),
    nearestLeadMedianMin: round(quantile(nearestLeads, 0.5), 1),
    alertEpisodes: episodes,
    falseAlertEpisodes: falseEpisodes,
    falseAlertEpisodesPerDay: round(falseEpisodes / days, 3),
    alertEpisodesHitRate: episodes ? round((episodes - falseEpisodes) / episodes) : null,
  };
}

function evaluateScores(samples, scores, onsets, key, periodStart, periodEnd, thr = PRIMARY_THRESHOLD) {
  let brier = 0;
  let positives = 0;
  for (let i = 0; i < samples.length; i++) {
    brier += (scores[i] - samples[i][key]) ** 2;
    if (samples[i][key] === 1) positives++;
  }
  return {
    n: samples.length,
    positives,
    baseRate: round(positives / samples.length),
    auc: round(auc(samples, scores, key)),
    brier: round(brier / samples.length),
    threshold: thr,
    ...thresholdMetrics(scores, samples, key, thr),
    events: eventStats(scores, samples, onsets, key, thr, periodStart, periodEnd),
  };
}

// ----- Run -----
if (!existsSync(`${DIR}/supermag_5min_2001.csv`)) {
  throw new Error(`SuperMAG-Dateien fehlen in ${DIR}. Zuerst node scripts/fetch-supermag.mjs ${DIR}`);
}
console.log("loading data...");
const rowsByYear = {};
for (const y of YEARS) rowsByYear[y] = loadOmniYear(y);

console.log("running WINDMI 2001-2004...");
const t0 = Date.now();
const windmiAl = buildWindmiAl(rowsByYear);
console.log(`WINDMI done in ${((Date.now() - t0) / 1000).toFixed(1)} s`);

const yearData = {};
for (const year of YEARS) {
  const { rows, al1, t1 } = rowsByYear[year];
  const smMap = loadSupermagYear(year);
  const alOnsets = findOnsets(t1, al1);
  const smlOnsets = parseSmlOnsets(year);
  const samples = buildSamples(rows, smMap, windmiAl);
  labelSamples(samples, alOnsets, "yAL");
  labelSamples(samples, smlOnsets, "ySML");
  yearData[year] = {
    samples,
    alOnsets,
    smlOnsets,
    start: Date.UTC(year, 0, 1),
    end: Date.UTC(year + 1, 0, 1),
    omniRows: rows.length,
    smRows: smMap.size,
  };
  const complete = (dim) => samples.filter((s) => s.features.slice(0, dim).every(Number.isFinite)).length;
  console.log(
    year,
    "omni rows:", rows.length,
    "supermag 5-min rows:", smMap.size,
    "samples:", samples.length,
    "samples with magnetometer:", complete(17),
    "with WINDMI:", complete(24),
    "AL onsets:", alOnsets.length,
    "SML onsets:", smlOnsets.length,
  );
}

// Train each variant on 2001 samples with complete features for that variant.
const variants = {};
const trainByVariant = {};
for (const [id, dim] of Object.entries(VARIANT_DIM)) {
  const trainSamples = yearData[2001].samples.filter((s) =>
    s.features.slice(0, dim).every(Number.isFinite),
  );
  trainByVariant[id] = trainSamples;
  const stats = computeStats(trainSamples, dim);
  const { w, b } = trainLogistic(trainSamples, dim, "yAL", stats);
  variants[id] = {
    id,
    dim,
    names: ALL_NAMES.slice(0, dim),
    mean: stats.mean,
    std: stats.std,
    w,
    b,
    trainSamples: trainSamples.length,
  };
  console.log(
    "trained",
    id,
    "dim", dim,
    "n", trainSamples.length,
    "bias", round(b),
    "top weights",
    Object.fromEntries(
      ALL_NAMES.slice(0, dim)
        .map((n, i) => [n, round(w[i], 3)])
        .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
        .slice(0, 5),
    ),
  );
}

// Baseline sanity check against the stored model.
const stored = JSON.parse(readFileSync("src/lib/probabilistic-model.json", "utf8"));
const checkDiffs = variants.A.w.map((x, i) => Math.abs(x - stored.weights[i]));
const baselineCheck = {
  weightsMaxAbsDiff: round(Math.max(...checkDiffs), 6),
  biasAbsDiff: round(Math.abs(variants.A.b - stored.bias), 6),
  note: "Vergleich der neu trainierten A-Gewichte mit src/lib/probabilistic-model.json.",
};
console.log("baseline check", baselineCheck);

// Full-test baseline on all baseline samples (reference only).
const fullTest = [];
for (const y of TEST_YEARS) fullTest.push(...yearData[y].samples);
fullTest.sort((a, b) => a.t - b.t);
const fullTestAl = TEST_YEARS.flatMap((y) => yearData[y].alOnsets).sort((a, b) => a - b);
const fullTestSml = TEST_YEARS.flatMap((y) => yearData[y].smlOnsets).sort((a, b) => a - b);
const testStart = Date.UTC(TEST_YEARS[0], 0, 1);
const testEnd = Date.UTC(TEST_YEARS[TEST_YEARS.length - 1] + 1, 0, 1);
const fullScoresA = scoreSamples(fullTest, 10, variants.A);
const baselineFull = {
  samples: fullTest.length,
  AL: evaluateScores(fullTest, fullScoresA, fullTestAl, "yAL", testStart, testEnd),
  SML: evaluateScores(fullTest, fullScoresA, fullTestSml, "ySML", testStart, testEnd),
};

// Common test set: all 24 features finite (same samples for every variant).
const testSamples = fullTest.filter((s) => s.features.every(Number.isFinite));
console.log("common test samples:", testSamples.length, "of", fullTest.length);
const scores = {};
for (const id of Object.keys(VARIANT_DIM)) {
  scores[id] = scoreSamples(testSamples, VARIANT_DIM[id], variants[id]);
}

const pooled = {};
for (const id of Object.keys(VARIANT_DIM)) {
  pooled[id] = {
    features: variants[id].names,
    AL: evaluateScores(testSamples, scores[id], fullTestAl, "yAL", testStart, testEnd),
    SML: evaluateScores(testSamples, scores[id], fullTestSml, "ySML", testStart, testEnd),
    thresholdSweep: {
      AL: THRESHOLDS.map((thr) => ({
        ...thresholdMetrics(scores[id], testSamples, "yAL", thr),
        events: eventStats(scores[id], testSamples, fullTestAl, "yAL", thr, testStart, testEnd),
      })),
      SML: THRESHOLDS.map((thr) => ({
        ...thresholdMetrics(scores[id], testSamples, "ySML", thr),
        events: eventStats(scores[id], testSamples, fullTestSml, "ySML", thr, testStart, testEnd),
      })),
    },
  };
}

// Matched alert volume: each variant uses the threshold that yields the same number of
// alert steps on the common test set as A at 0.5.
const targetAlerts = scores.A.filter((p) => p >= PRIMARY_THRESHOLD).length;
const matchedOperatingPoint = { note: "Gleiches Alarmvolumen auf dem gemeinsamen Testset (Schwelle auf Testdaten gewählt; nur für den relativen Vergleich).", targetAlertSamples: targetAlerts, variants: {} };
for (const id of Object.keys(VARIANT_DIM)) {
  const sorted = scores[id].slice().sort((a, b) => b - a);
  const thr = round(sorted[Math.min(targetAlerts, sorted.length) - 1] ?? PRIMARY_THRESHOLD, 6);
  matchedOperatingPoint.variants[id] = {
    threshold: thr,
    AL: evaluateScores(testSamples, scores[id], fullTestAl, "yAL", testStart, testEnd, thr),
    SML: evaluateScores(testSamples, scores[id], fullTestSml, "ySML", testStart, testEnd, thr),
  };
}

const byYear = {};
for (const year of YEARS) {
  const d = yearData[year];
  const ys = d.samples.filter((s) => s.features.every(Number.isFinite));
  if (ys.length === 0) continue;
  byYear[year] = { samples: ys.length };
  for (const id of Object.keys(VARIANT_DIM)) {
    const sc = scoreSamples(ys, VARIANT_DIM[id], variants[id]);
    byYear[year][id] = {
      AL: evaluateScores(ys, sc, d.alOnsets, "yAL", d.start, d.end),
      SML: evaluateScores(ys, sc, d.smlOnsets, "ySML", d.start, d.end),
    };
  }
}

const summary = {};
for (const [label, group] of [
  ["baselineFull", baselineFull],
  ["pooled", pooled],
  ["matched", matchedOperatingPoint.variants],
]) {
  summary[label] = {};
  for (const id of ["A", "B", "C", "D"]) {
    if (!group[id]) continue;
    // baselineFull has no variant key.
    const r = group[id];
    summary[label][id] = {
      AL: `${r.AL.auc} / ${r.AL.brier} / hit ${r.AL.events.hitRate} (lead15 ${r.AL.events.hitRateLead15Min}) / falseEp ${r.AL.events.falseAlertEpisodesPerDay} / thr ${r.AL.threshold}`,
      SML: `${r.SML.auc} / ${r.SML.brier} / hit ${r.SML.events.hitRate} (lead15 ${r.SML.events.hitRateLead15Min}) / falseEp ${r.SML.events.falseAlertEpisodesPerDay} / thr ${r.SML.threshold}`,
    };
  }
}
summary.baselineFull = {
  samples: baselineFull.samples,
  AL: `${baselineFull.AL.auc} / ${baselineFull.AL.brier} / hit ${baselineFull.AL.events.hitRate} (lead15 ${baselineFull.AL.events.hitRateLead15Min}) / falseEp ${baselineFull.AL.events.falseAlertEpisodesPerDay} / thr ${baselineFull.AL.threshold}`,
  SML: `${baselineFull.SML.auc} / ${baselineFull.SML.brier} / hit ${baselineFull.SML.events.hitRate} (lead15 ${baselineFull.SML.events.hitRateLead15Min}) / falseEp ${baselineFull.SML.events.falseAlertEpisodesPerDay} / thr ${baselineFull.SML.threshold}`,
};
console.log("SUMMARY", JSON.stringify(summary, null, 1));

const fullModel = (v) => ({
  features: v.names,
  standardization: {
    mean: v.mean.map((x) => +x.toPrecision(6)),
    std: v.std.map((x) => +x.toPrecision(6)),
  },
  weights: v.w.map((x) => +x.toPrecision(6)),
  bias: +v.b.toPrecision(6),
  trainSamples: v.trainSamples,
});

const out = {
  generatedAt: new Date().toISOString(),
  description:
    "Phase-1-Vergleich: Solarwind-Baseline (A) vs. +SuperMAG SML/SMU/SME (B) vs. +MLT-Sektoren (C) vs. +WINDMI-Abweichung (D). Training 2001, Test 2002-2004 (out of sample), gegen AL- und SML-Onsets.",
  method: {
    target: "Substurm-Onset in (t, t+60 min]",
    training: "2001, logistische Regression, Standardisierung nur aus dem Training, keine Abstimmung auf 2002-2004",
    alOnsets: "Newell & Gjerloev (2011) Kriterien auf 1-min-AL (OMNI_HRO_1MIN)",
    smlOnsets: "Offizielle Newell-&-Gjerloev-(2011)-Onset-Liste von SuperMAG (list=newell)",
    supermagData:
      "1-min SML, SMU, SME, SMLr/SMLrmlt (24 MLT-Sektoren, je 3 h MLT-Fenster), SMUr; kausal zu 5-min-Werten aggregiert: Zeitpunkt T nutzt die 1-min-Werte in (T-5 min, T].",
    supermagTerms:
      "SuperMAG-Daten wurden nur lokal verarbeitet und nicht in das Repository übernommen (SuperMAG Rules of the Road).",
    windmi: "WINDMI mit nominellen Parametern (wie Live-App), durchgehend 2001-2004 aus dem Nullzustand; erste 12 h 2001 sind Aufwärmphase.",
    commonTestSet:
      "Alle Varianten auf denselben 5-min-Schritten mit vollständigen 24 Merkmalen (Solarwind, SuperMAG, WINDMI) ausgewertet.",
    matchedOperatingPoint:
      "Schwelle je Variante so gewählt, dass sie auf dem Testset gleich viele Alarm-Schritte erzeugt wie A bei 0.5. Die Schwelle ist auf Testdaten gewählt und nur für den relativen Vergleich gedacht.",
    lead15:
      "hitRateLead15Min: Anteil der Onsets mit mindestens einem Alarm 15-60 min vor dem Onset (Nowcast-Alarme unter 15 min zählen nicht).",
    caveat:
      "SML ist zugleich Merkmal und Grundlage der SML-Onset-Liste; SML-Ergebnisse sind daher nicht unabhängig. AL-Ergebnisse und die getrennte Lead15-Auswertung sind wichtiger.",
  },
  dataSummary: Object.fromEntries(
    YEARS.map((y) => [
      y,
      {
        omniRows: yearData[y].omniRows,
        supermag5minRows: yearData[y].smRows,
        onsetsAL: yearData[y].alOnsets.length,
        onsetsSML: yearData[y].smlOnsets.length,
        samples: yearData[y].samples.length,
      },
    ]),
  ),
  featureBlocks: {
    A: BASE_NAMES,
    B: B_NAMES,
    C: C_NAMES,
    D: D_NAMES,
  },
  baselineCheck,
  baselineFull,
  pooled,
  matchedOperatingPoint,
  byYear,
};

// Keep trained weights local only: SuperMAG-based derived model parameters are not
// redistributed (SuperMAG Rules of the Road). The public report has aggregate metrics only.
const localModels = Object.fromEntries(
  Object.keys(VARIANT_DIM).map((id) => [id, fullModel(variants[id])]),
);
writeFileSync(`${DIR}/supermag-models.json`, JSON.stringify(localModels, null, 2) + "\n");
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
console.log("wrote", OUT);
console.log("wrote local models", `${DIR}/supermag-models.json`);
