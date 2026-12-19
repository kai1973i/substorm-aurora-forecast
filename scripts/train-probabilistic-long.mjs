/**
 * Multi-year training and temporal validation of the probabilistic
 * substorm-onset model (solar-wind features only).
 *
 * Split (chronological, no shuffling):
 *   Training:   2001-2019 (19 years, solar cycles 23 and 24)
 *   Validation: 2020-2021 (only to choose the operating threshold)
 *   Test:       2022-2024 (out of sample)
 *
 * Model version written with WRITE_MODEL=1: 3.0.0
 * The previous model (version 2.0.0, training 2001-2013) is read from MODEL_OUT
 * before it is overwritten and compared on the same test years 2022-2024.
 *
 * Features and onset definition are identical to the live model
 * (src/lib/probabilistic.ts, scripts/train-probabilistic.mjs, scripts/validate-live.mjs):
 *   - 10 features from 4 h of 5-minute OMNI solar wind
 *   - Newell & Gjerloev (2011) criteria on 1-min AL as target (onset in next 60 min)
 *   - SuperMAG Newell & Gjerloev (2011) onset list (from SML) as second target
 *   - L2 logistic regression (l2 = 1e-3, lr = 0.5, 1500 epochs), standardized features
 *
 * Data, in DIR (/tmp/omni):
 *   omni_YYYY.csv        OMNI_HRO_5MIN  BY_GSM,BZ_GSM,flow_speed,Vx,proton_density,T,AL_INDEX
 *                        (2001-2018: NASA CDAWeb HAPI; 2019-2024: built from ACE 1-min
 *                        real-time data with scripts/fetch-omni-ace.mts because CDAWeb was
 *                        not reachable, shifted to Earth with (1.5e9 m - 10 R_E)/v)
 *   al1m_YYYY.csv        OMNI_HRO_1MIN  AL_INDEX (2019-2024: WDC Kyoto min_ae)
 *   sml_newell_YYYY.txt  SuperMAG substorm list (Newell & Gjerloev 2011, list=newell)
 *
 * Run:
 *   node scripts/train-probabilistic-long.mjs /tmp/omni
 * Optional env:
 *   WRITE_MODEL=1   write src/lib/probabilistic-model.json if the new model is not worse
 *                   than the previous model on the 2022-2024 test set
 * Writes public/data/validation-model.json.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const DIR = process.argv[2] ?? "/tmp/omni";
const MODEL_OUT = "src/lib/probabilistic-model.json";
const VALIDATION_OUT = "public/data/validation-model.json";
const WRITE_MODEL = process.env.WRITE_MODEL === "1";

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const TRAIN_YEARS = range(2001, 2019);
const VAL_YEARS = [2020, 2021];
const TEST_YEARS = [2022, 2023, 2024];
const ALL_YEARS = [...TRAIN_YEARS, ...VAL_YEARS, ...TEST_YEARS];
const THRESHOLDS = [0.2, 0.3, 0.4, 0.5, 0.6];
const PRIMARY_THRESHOLD = 0.5;
const HORIZON_MS = 60 * 60 * 1000;
const EPOCHS = 1500;
const DIM = 10;

const FEATURE_NAMES = [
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

function loadYear(year) {
  const rows = readCsv(`${DIR}/omni_${year}.csv`, 8).map((r) => ({
    t: r.t,
    by: clean(r.vals[0], 9999.99, 9999),
    bz: clean(r.vals[1], 9999.99, 9999),
    v: clean(r.vals[2], 99999.9, 9999),
    n: clean(r.vals[4], 999.99, 999),
  }));
  const al1m = readCsv(`${DIR}/al1m_${year}.csv`, 2);
  const al1 = al1m.map((r) => clean(r.vals[0], 99999, 9999));
  const t1 = al1m.map((r) => r.t);
  return { rows, al1, t1 };
}

/** Newell & Gjerloev (2011) onset criteria on 1-min AL (identical to training). */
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

/** Official SuperMAG Newell & Gjerloev (2011) onset list (SML-based). */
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

function meanRange(a, from, to) {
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

/** Build feature matrix for one year (same feature math as src/lib/probabilistic.ts). */
function buildYear(year) {
  const { rows, al1, t1 } = loadYear(year);
  const alOnsets = findOnsets(t1, al1);
  const smlOnsets = parseSmlOnsets(year);

  const by = fillForward(rows.map((r) => r.by));
  const bz = fillForward(rows.map((r) => r.bz));
  const v = fillForward(rows.map((r) => r.v));
  const n = fillForward(rows.map((r) => r.n));
  const N = rows.map((_, i) => newell(by[i], bz[i], v[i]));
  const bs = rows.map((_, i) => Math.max(0, -bz[i]));
  const bt = rows.map((_, i) => Math.hypot(by[i], bz[i]));
  const ln = n.map((x) => Math.log10(Math.max(x, 0.01)));

  const times = [];
  const feats = [];
  for (let i = 48; i < rows.length; i++) {
    const f = [
      meanRange(N, i - 5, i + 1),
      meanRange(N, i - 11, i + 1),
      meanRange(N, i - 23, i + 1),
      meanRange(N, i - 47, i + 1),
      meanRange(bs, i - 11, i + 1),
      meanRange(bs, i - 35, i + 1),
      meanRange(v, i - 11, i + 1) / 100,
      meanRange(ln, i - 11, i + 1),
      meanRange(N, i - 5, i + 1) - meanRange(N, i - 17, i - 6),
      meanRange(bt, i - 11, i + 1),
    ];
    if (f.some((x) => !Number.isFinite(x))) continue;
    times.push(rows[i].t);
    feats.push(f);
  }
  const count = times.length;
  const tArr = Float64Array.from(times);
  const X = new Float32Array(count * DIM);
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < DIM; k++) X[i * DIM + k] = feats[i][k];
  }
  const label = (onsets) => {
    const y = new Uint8Array(count);
    let j = 0;
    for (let i = 0; i < count; i++) {
      while (j < onsets.length && onsets[j] <= tArr[i]) j++;
      if (j < onsets.length && onsets[j] <= tArr[i] + HORIZON_MS) y[i] = 1;
    }
    return y;
  };
  return {
    year,
    count,
    X,
    t: tArr,
    yAL: label(alOnsets),
    ySML: label(smlOnsets),
    alOnsets,
    smlOnsets,
    start: Date.UTC(year, 0, 1),
    end: Date.UTC(year + 1, 0, 1),
  };
}

// ----- Metrics (same definitions as scripts/validate-live.mjs) -----
function sigmoid(z) {
  return 1 / (1 + Math.exp(-z));
}
function round(x, d = 4) {
  if (x === null || !Number.isFinite(x)) return null;
  const f = 10 ** d;
  return Math.round(x * f) / f;
}
function quantile(sorted, q) {
  if (sorted.length === 0) return null;
  const idx = (sorted.length - 1) * q;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function concatYears(years, data) {
  let n = 0;
  for (const y of years) n += data[y].count;
  const X = new Float32Array(n * DIM);
  const t = new Float64Array(n);
  const yAL = new Uint8Array(n);
  const ySML = new Uint8Array(n);
  let off = 0;
  const alOnsets = [];
  const smlOnsets = [];
  for (const y of years) {
    const d = data[y];
    X.set(d.X, off * DIM);
    t.set(d.t, off);
    yAL.set(d.yAL, off);
    ySML.set(d.ySML, off);
    off += d.count;
    alOnsets.push(...d.alOnsets);
    smlOnsets.push(...d.smlOnsets);
  }
  alOnsets.sort((a, b) => a - b);
  smlOnsets.sort((a, b) => a - b);
  return {
    years,
    n,
    X,
    t,
    yAL,
    ySML,
    alOnsets,
    smlOnsets,
    start: Date.UTC(years[0], 0, 1),
    end: Date.UTC(years[years.length - 1] + 1, 0, 1),
  };
}

function trainLogistic(X, Y, n, { l2 = 1e-3, lr = 0.5, epochs = EPOCHS } = {}) {
  const w = new Float64Array(DIM);
  let b = 0;
  const gw = new Float64Array(DIM);
  for (let ep = 0; ep < epochs; ep++) {
    gw.fill(0);
    let gb = 0;
    for (let i = 0; i < n; i++) {
      const off = i * DIM;
      let z = b;
      for (let k = 0; k < DIM; k++) z += w[k] * X[off + k];
      const err = sigmoid(z) - Y[i];
      for (let k = 0; k < DIM; k++) gw[k] += err * X[off + k];
      gb += err;
    }
    for (let k = 0; k < DIM; k++) w[k] -= lr * (gw[k] / n + l2 * w[k]);
    b -= lr * (gb / n);
  }
  return { w, b };
}

function scoreSet(set, model) {
  const out = new Float64Array(set.n);
  const { mean, std, weights, bias } = model;
  for (let i = 0; i < set.n; i++) {
    const off = i * DIM;
    let z = bias;
    for (let k = 0; k < DIM; k++) z += weights[k] * ((set.X[off + k] - mean[k]) / std[k]);
    out[i] = sigmoid(z);
  }
  return out;
}

function auc(scores, labels) {
  const pairs = [];
  for (let i = 0; i < scores.length; i++) pairs.push({ score: scores[i], y: labels[i] });
  pairs.sort((a, b) => a.score - b.score);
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

function thresholdMetrics(scores, labels, thr) {
  let tp = 0, fp = 0, tn = 0, fn = 0;
  for (let i = 0; i < scores.length; i++) {
    const alert = scores[i] >= thr;
    if (labels[i] === 1) {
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
    tp, fp, tn, fn,
    tpr: round(recall),
    fpr: round(fpr),
    precision: round(precision),
    falseDiscoveryRate: precision === null ? null : round(1 - precision),
    tss: recall === null || fpr === null ? null : round(recall - fpr),
    alertSamples: tp + fp,
    alertHours: round(((tp + fp) * 5) / 60, 1),
  };
}

/** Event-level statistics for one onset list and one threshold. */
function eventStats(set, scores, onsets, labels, thr) {
  const firstT = set.t[0];
  const evalOnsets = onsets.filter(
    (T) => T >= Math.max(set.start + HORIZON_MS, firstT + HORIZON_MS) && T <= set.end,
  );
  const leads = [];
  const nearestLeads = [];
  let hits = 0;
  let cursor = 0;
  for (const T of evalOnsets) {
    const from = T - HORIZON_MS;
    while (cursor < set.n && set.t[cursor] < from) cursor++;
    let i = cursor;
    let firstAlert = null;
    let lastAlert = null;
    while (i < set.n && set.t[i] < T) {
      if (scores[i] >= thr) {
        if (firstAlert === null) firstAlert = set.t[i];
        lastAlert = set.t[i];
      }
      i++;
    }
    if (firstAlert !== null) {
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
  for (let i = 0; i < set.n; i++) {
    if (scores[i] >= thr) {
      if (!inEp || set.t[i] - lastAlertT > 30 * 60 * 1000) {
        if (inEp && !epHasTp) falseEpisodes++;
        episodes++;
        inEp = true;
        epHasTp = false;
      }
      if (labels[i] === 1) epHasTp = true;
      lastAlertT = set.t[i];
    }
  }
  if (inEp && !epHasTp) falseEpisodes++;
  const days = (set.end - Math.max(set.start, firstT)) / 86400000;
  return {
    threshold: thr,
    evaluableOnsets: evalOnsets.length,
    hits,
    misses: evalOnsets.length - hits,
    hitRate: evalOnsets.length ? round(hits / evalOnsets.length) : null,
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

function scoreSummary(scores, labels) {
  let brier = 0;
  let positives = 0;
  for (let i = 0; i < scores.length; i++) {
    brier += (scores[i] - labels[i]) ** 2;
    if (labels[i] === 1) positives++;
  }
  return {
    n: scores.length,
    positives,
    baseRate: round(positives / scores.length),
    auc: round(auc(scores, labels)),
    brier: round(brier / scores.length),
  };
}

function evaluateSet(set, scores, key, onsets, thr) {
  const labels = key === "yAL" ? set.yAL : set.ySML;
  return {
    ...scoreSummary(scores, labels),
    ...thresholdMetrics(scores, labels, thr),
    events: eventStats(set, scores, onsets, labels, thr),
  };
}

// ----- Load all years -----
console.log("loading OMNI years...");
const data = {};
for (const year of ALL_YEARS) {
  const d = buildYear(year);
  data[year] = d;
  console.log(
    year,
    "samples:", d.count,
    "AL onsets:", d.alOnsets.length,
    "SML onsets:", d.smlOnsets.length,
  );
}

// ----- Train on 2001-2019 -----
const trainSet = concatYears(TRAIN_YEARS, data);
const valSet = concatYears(VAL_YEARS, data);
const testSet = concatYears(TEST_YEARS, data);
console.log(
  "train samples:", trainSet.n,
  "val samples:", valSet.n,
  "test samples:", testSet.n,
);

const mean = new Float64Array(DIM);
for (let i = 0; i < trainSet.n; i++) {
  const off = i * DIM;
  for (let k = 0; k < DIM; k++) mean[k] += trainSet.X[off + k];
}
for (let k = 0; k < DIM; k++) mean[k] /= trainSet.n;
const std = new Float64Array(DIM);
for (let i = 0; i < trainSet.n; i++) {
  const off = i * DIM;
  for (let k = 0; k < DIM; k++) {
    const x = trainSet.X[off + k] - mean[k];
    std[k] += x * x;
  }
}
for (let k = 0; k < DIM; k++) std[k] = Math.sqrt(std[k] / trainSet.n) || 1;

// Standardize the training matrix in place; keep sets raw for model scoring.
const Xs = new Float32Array(trainSet.n * DIM);
for (let i = 0; i < trainSet.n; i++) {
  const off = i * DIM;
  for (let k = 0; k < DIM; k++) Xs[off + k] = (trainSet.X[off + k] - mean[k]) / std[k];
}
const t0 = Date.now();
console.log("training logistic regression (19 years,", EPOCHS, "epochs)...");
const { w, b } = trainLogistic(Xs, trainSet.yAL, trainSet.n);
console.log("trained in", ((Date.now() - t0) / 1000).toFixed(1), "s");
Xs.fill(0); // release

const candidate = {
  mean: Array.from(mean),
  std: Array.from(std),
  weights: Array.from(w),
  bias: b,
};
const prevRaw = JSON.parse(readFileSync(MODEL_OUT, "utf8"));
const previous = {
  mean: prevRaw.standardization.mean,
  std: prevRaw.standardization.std,
  weights: prevRaw.weights,
  bias: prevRaw.bias,
};

const candidateTrainScores = scoreSet(trainSet, candidate);
const candidateValScores = scoreSet(valSet, candidate);
const candidateTestScores = scoreSet(testSet, candidate);
const previousValScores = scoreSet(valSet, previous);
const previousTestScores = scoreSet(testSet, previous);

// ----- Threshold selection on validation (2020-2021) only -----
// Equal alert volume: choose the candidate threshold that produces the same number
// of alert samples on validation as the previous model at threshold 0.5.
const targetValAlerts = previousValScores.reduce((a, p) => a + (p >= PRIMARY_THRESHOLD ? 1 : 0), 0);
const sortedVal = Float64Array.from(candidateValScores).sort();
const idx = Math.min(Math.max(sortedVal.length - targetValAlerts, 0), sortedVal.length - 1);
const matchedThreshold = round(sortedVal[idx] ?? PRIMARY_THRESHOLD, 6);

// ----- Summaries -----
function summarize(set, scores, thr, key) {
  const onsets = key === "AL" ? set.alOnsets : set.smlOnsets;
  const labels = key === "AL" ? set.yAL : set.ySML;
  return {
    ...scoreSummary(scores, labels),
    ...thresholdMetrics(scores, labels, thr),
    events: eventStats(set, scores, onsets, labels, thr),
  };
}

const testSummary = (scores, thr) => ({
  threshold: thr,
  AL: evaluateSet(testSet, scores, "yAL", testSet.alOnsets, thr),
  SML: evaluateSet(testSet, scores, "ySML", testSet.smlOnsets, thr),
});

const candidateTest = testSummary(candidateTestScores, PRIMARY_THRESHOLD);
const previousTest = testSummary(previousTestScores, PRIMARY_THRESHOLD);
const candidateTestMatched = testSummary(candidateTestScores, matchedThreshold);
const candidateTrain = {
  AL: summarize(trainSet, candidateTrainScores, PRIMARY_THRESHOLD, "AL"),
};
const candidateValidation = {
  threshold: PRIMARY_THRESHOLD,
  AL: evaluateSet(valSet, candidateValScores, "yAL", valSet.alOnsets, PRIMARY_THRESHOLD),
  SML: evaluateSet(valSet, candidateValScores, "ySML", valSet.smlOnsets, PRIMARY_THRESHOLD),
};
const previousValidation = {
  threshold: PRIMARY_THRESHOLD,
  AL: evaluateSet(valSet, previousValScores, "yAL", valSet.alOnsets, PRIMARY_THRESHOLD),
  SML: evaluateSet(valSet, previousValScores, "ySML", valSet.smlOnsets, PRIMARY_THRESHOLD),
};

// Per test year at threshold 0.5.
const byYearTest = {};
for (const year of TEST_YEARS) {
  const ys = concatYears([year], data);
  const cs = scoreSet(ys, candidate);
  const ps = scoreSet(ys, previous);
  byYearTest[year] = {
    period: { start: new Date(ys.start).toISOString(), end: new Date(ys.end).toISOString() },
    alOnsets: ys.alOnsets.length,
    smlOnsets: ys.smlOnsets.length,
    candidate: {
      AL: evaluateSet(ys, cs, "yAL", ys.alOnsets, PRIMARY_THRESHOLD),
      SML: evaluateSet(ys, cs, "ySML", ys.smlOnsets, PRIMARY_THRESHOLD),
    },
    previous: {
      AL: evaluateSet(ys, ps, "yAL", ys.alOnsets, PRIMARY_THRESHOLD),
      SML: evaluateSet(ys, ps, "ySML", ys.smlOnsets, PRIMARY_THRESHOLD),
    },
  };
}

// Threshold sweep on the test years (overview; 0.5 is the documented threshold).
const thresholdTable = THRESHOLDS.map((thr) => {
  const al = evaluateSet(testSet, candidateTestScores, "yAL", testSet.alOnsets, thr);
  const sml = evaluateSet(testSet, candidateTestScores, "ySML", testSet.smlOnsets, thr);
  return {
    threshold: thr,
    tpr: al.tpr,
    fpr: al.fpr,
    precision: al.precision,
    tss: al.tss,
    alertSamples: al.alertSamples,
    alertHours: al.alertHours,
    hitRateEventsAl: al.events.hitRate,
    hitRateEventsSml: sml.events.hitRate,
    falseAlertEpisodesPerDayAl: al.events.falseAlertEpisodesPerDay,
    falseAlertEpisodesPerDaySml: sml.events.falseAlertEpisodesPerDay,
    leadMedianMin: al.events.leadMedianMin,
    smlTpr: sml.tpr,
    smlFpr: sml.fpr,
  };
});
const previousThresholdTable = THRESHOLDS.map((thr) => {
  const al = evaluateSet(testSet, previousTestScores, "yAL", testSet.alOnsets, thr);
  const sml = evaluateSet(testSet, previousTestScores, "ySML", testSet.smlOnsets, thr);
  return {
    threshold: thr,
    tpr: al.tpr,
    fpr: al.fpr,
    precision: al.precision,
    tss: al.tss,
    hitRateEventsAl: al.events.hitRate,
    hitRateEventsSml: sml.events.hitRate,
    falseAlertEpisodesPerDayAl: al.events.falseAlertEpisodesPerDay,
    falseAlertEpisodesPerDaySml: sml.events.falseAlertEpisodesPerDay,
    leadMedianMin: al.events.leadMedianMin,
  };
});

// Decision rule: replace the previous model only if the long-trained model is not
// clearly worse on the out-of-sample test years (AUC and event hit rate, AL at 0.5).
const aucDiff = candidateTest.AL.auc - previousTest.AL.auc;
const hitDiff = candidateTest.AL.events.hitRate - previousTest.AL.events.hitRate;
const replaceModel = aucDiff >= -0.005 && hitDiff >= -0.02;

console.log("weights:", Object.fromEntries(FEATURE_NAMES.map((n, i) => [n, +w[i].toFixed(4)])));
console.log("bias:", +b.toFixed(4));
console.log("matched threshold (validation):", matchedThreshold);
console.log("CANDIDATE test 2022-2024 AL:", JSON.stringify(candidateTest.AL));
console.log("CANDIDATE test 2022-2024 SML:", JSON.stringify(candidateTest.SML));
console.log("PREVIOUS  test 2022-2024 AL:", JSON.stringify(previousTest.AL));
console.log("PREVIOUS  test 2022-2024 SML:", JSON.stringify(previousTest.SML));
console.log("CANDIDATE matched AL:", JSON.stringify(candidateTestMatched.AL));
console.log("replace previous model:", replaceModel, { aucDiff: round(aucDiff, 4), hitDiff: round(hitDiff, 4) });

const modelInUse = replaceModel ? "long" : "previous";

const validationOut = {
  generatedAt: new Date().toISOString(),
  description:
    "Mehrjähriges Training und zeitgetrennte Prüfung des solarwind-basierten Wahrscheinlichkeitsmodells (Version 3.0.0). Training 2001-2019 (Sonnenzyklen 23 und 24), Validierung 2020-2021 nur zur Schwellenwahl, Test 2022-2024 außerhalb des Trainings.",
  dataNote:
    "2001-2018: NASA CDAWeb HAPI OMNI_HRO_5MIN/1MIN. 2019-2024: CDAWeb war nicht erreichbar; Solarwind aus ACE-1-min-Echtzeitdaten (NOAA SWPC Archiv über NASA Solarsoft), auf Erde verschoben mit (1,5e9 m - 10 R_E)/v und zu 5-min-Mitteln gemittelt; AL aus WDC Kyoto min_ae (1-min, vorläufig). SuperMAG-Onset-Listen 2001-2024 von SuperMAG.",
  modelInUse,
  primaryThreshold: PRIMARY_THRESHOLD,
  thresholds: THRESHOLDS,
  split: {
    train: TRAIN_YEARS,
    validation: VAL_YEARS,
    test: TEST_YEARS,
  },
  features: FEATURE_NAMES,
  method: {
    probability: "Logistische Regression, Merkmale wie src/lib/probabilistic.ts (4 h Vorgeschichte)",
    alOnsets: "Newell & Gjerloev (2011) Kriterien auf 1-min-AL (OMNI_HRO_1MIN, WDC Kyoto)",
    smlOnsets:
      "Offizielle Newell-&-Gjerloev-(2011)-Onset-Liste von SuperMAG, bestimmt aus dem 1-min-SML-Index",
    horizonMinutes: 60,
    epochs: EPOCHS,
    l2: 0.001,
    learningRate: 0.5,
    matchedThreshold:
      "Schwelle des neuen Modells, die auf den Validierungsjahren 2020-2021 dieselbe Zahl von Alarm-Schritten erzeugt wie das bisherige Modell bei Schwelle 0,5.",
  },
  candidate: {
    weights: Object.fromEntries(FEATURE_NAMES.map((n, i) => [n, +w[i].toPrecision(6)])),
    bias: +b.toPrecision(6),
    training: {
      period: "2001-01-01 to 2019-12-31 (OMNI 5-min 2001-2018, ACE 5-min 2019; onsets from 1-min AL)",
      samples: trainSet.n,
      baseRate: round(trainSet.yAL.reduce((a, x) => a + x, 0) / trainSet.n),
    },
    train: candidateTrain,
    validation: candidateValidation,
    test: candidateTest,
    matchedThreshold,
    matchedThresholdValidationAlertSamples: targetValAlerts,
    testMatchedThreshold: candidateTestMatched,
    byYearTest,
    thresholdSweep: thresholdTable,
  },
  previousModel: {
    description:
      "Bisheriges Modell (Version 2.0.0, Training 2001-2013) auf denselben Testjahren 2022-2024.",
    training: prevRaw.training,
    validationOriginal: prevRaw.validation,
    validation: previousValidation,
    test: previousTest,
    byYearTest: Object.fromEntries(
      TEST_YEARS.map((y) => [
        y,
        {
          AL: byYearTest[y].previous.AL,
          SML: byYearTest[y].previous.SML,
        },
      ]),
    ),
    thresholdSweep: previousThresholdTable,
  },
  decision: {
    replaced: replaceModel,
    rule:
      "Das neue Modell ersetzt das bisherige nur, wenn es auf den Testjahren 2022-2024 nicht deutlich schlechter ist (ROC-AUC höchstens 0,005 niedriger, Trefferquote auf Onset-Ebene höchstens 2 Prozentpunkte niedriger, jeweils AL, Schwelle 0,5).",
    aucDiffAl: round(aucDiff, 4),
    hitRateEventsAlDiff: round(hitDiff, 4),
  },
};

mkdirSync(dirname(VALIDATION_OUT), { recursive: true });
writeFileSync(VALIDATION_OUT, JSON.stringify(validationOut, null, 2) + "\n");
console.log("wrote", VALIDATION_OUT);

if (replaceModel && WRITE_MODEL) {
  const c = candidateTest;
  const trainN = trainSet.n;
  const newModel = {
    version: "3.0.0",
    type: "logistic_regression",
    target: "substorm onset within 60 min",
    onsetDefinition: prevRaw.onsetDefinition,
    features: FEATURE_NAMES,
    standardization: {
      mean: candidate.mean.map((x) => +x.toPrecision(6)),
      std: candidate.std.map((x) => +x.toPrecision(6)),
    },
    weights: candidate.weights.map((x) => +x.toPrecision(6)),
    bias: +candidate.bias.toPrecision(6),
    training: {
      period: "2001-01-01 to 2019-12-31 (OMNI 5-min 2001-2018, ACE 5-min 2019; onsets from 1-min AL)",
      samples: trainN,
      baseRate: round(trainSet.yAL.reduce((a, x) => a + x, 0) / trainN),
    },
    validation: {
      period: "2022-01-01 to 2024-12-31 (chronological hold-out)",
      n: c.AL.n,
      baseRate: c.AL.baseRate,
      auc: c.AL.auc,
      brier: c.AL.brier,
      tss: c.AL.tss,
      tpr: c.AL.tpr,
      fpr: c.AL.fpr,
      threshold: PRIMARY_THRESHOLD,
    },
    trainMetrics: {
      n: candidateTrain.AL.n,
      baseRate: candidateTrain.AL.baseRate,
      auc: candidateTrain.AL.auc,
      brier: candidateTrain.AL.brier,
      tss: candidateTrain.AL.tss,
      tpr: candidateTrain.AL.tpr,
      fpr: candidateTrain.AL.fpr,
      threshold: PRIMARY_THRESHOLD,
    },
    dataSource:
      "2001-2018: NASA CDAWeb HAPI OMNI_HRO_5MIN/1MIN; 2019-2024: ACE 1-min real-time (NOAA SWPC archive via NASA Solarsoft, shifted to Earth) and WDC Kyoto min_ae; SuperMAG onset lists 2001-2024",
  };
  writeFileSync(MODEL_OUT, JSON.stringify(newModel, null, 2) + "\n");
  console.log("wrote", MODEL_OUT);
} else {
  console.log("model file not changed (replaceModel =", replaceModel, ", WRITE_MODEL =", WRITE_MODEL, ")");
}
