/**
 * Train and compare two variants of the probabilistic onset model:
 *   - AL model:  target = Newell & Gjerloev (2011) onsets on 1-min AL
 *   - SML model: target = official SuperMAG Newell & Gjerloev (2011) onset list
 *
 * Both models use the same 10 features and the same logistic-regression settings.
 * Training: 2001 only. Test: 2002-2004 (out of sample), evaluated against AL and SML onsets.
 *
 * Data (download into DIR, default /tmp/omni):
 *   omni_YYYY.csv        OMNI_HRO_5MIN  BY_GSM,BZ_GSM,flow_speed,Vx,proton_density,T,AL_INDEX
 *   al1m_YYYY.csv        OMNI_HRO_1MIN  AL_INDEX
 *   sml_newell_YYYY.txt  SuperMAG substorm list (Newell & Gjerloev 2011, list=newell)
 *
 * Run:  node scripts/compare-sml-al.mjs /tmp/omni
 * Writes public/data/validation-sml-model.json and src/lib/probabilistic-model-sml.json
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const DIR = process.argv[2] ?? "/tmp/omni";
const OUT = "public/data/validation-sml-model.json";
const OUT_MODEL = "src/lib/probabilistic-model-sml.json";
const YEARS = [2001, 2002, 2003, 2004];
const TEST_YEARS = [2002, 2003, 2004];
const PRIMARY_THRESHOLD = 0.5;
const THRESHOLDS = [0.2, 0.3, 0.4, 0.5, 0.6];
const HORIZON_MS = 60 * 60 * 1000;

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

// ----- Feature extraction: identical to src/lib/probabilistic.ts -----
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

function sigmoid(z) {
  return 1 / (1 + Math.exp(-z));
}

function buildSamples(rows) {
  const by = fillForward(rows.map((r) => r.by));
  const bz = fillForward(rows.map((r) => r.bz));
  const v = fillForward(rows.map((r) => r.v));
  const n = fillForward(rows.map((r) => r.n));
  const N = rows.map((_, i) => newell(by[i], bz[i], v[i]));
  const bs = rows.map((_, i) => Math.max(0, -bz[i]));
  const bt = rows.map((_, i) => Math.hypot(by[i], bz[i]));
  const ln = n.map((x) => Math.log10(Math.max(x, 0.01)));

  const samples = [];
  for (let i = 48; i < rows.length; i++) {
    const features = [
      mean(N, i - 5, i + 1),
      mean(N, i - 11, i + 1),
      mean(N, i - 23, i + 1),
      mean(N, i - 47, i + 1),
      mean(bs, i - 11, i + 1),
      mean(bs, i - 35, i + 1),
      mean(v, i - 11, i + 1) / 100,
      mean(ln, i - 11, i + 1),
      mean(N, i - 5, i + 1) - mean(N, i - 17, i - 6),
      mean(bt, i - 11, i + 1),
    ];
    if (features.some((x) => !Number.isFinite(x))) continue;
    samples.push({ t: rows[i].t, features, yAL: 0, ySML: 0 });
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

// ----- Training: identical algorithm/settings to scripts/train-probabilistic.mjs -----
function computeStats(samples) {
  const d = samples[0].features.length;
  const meanV = new Array(d).fill(0);
  const std = new Array(d).fill(0);
  for (const s of samples) for (let i = 0; i < d; i++) meanV[i] += s.features[i];
  for (let i = 0; i < d; i++) meanV[i] /= samples.length;
  for (const s of samples)
    for (let i = 0; i < d; i++) std[i] += (s.features[i] - meanV[i]) ** 2;
  for (let i = 0; i < d; i++) std[i] = Math.sqrt(std[i] / samples.length) || 1;
  return { mean: meanV, std };
}

function standardizeFeatures(features, stats) {
  return features.map((v, i) => (v - stats.mean[i]) / stats.std[i]);
}

function trainLogistic(samples, stats, key, { l2 = 1e-3, lr = 0.5, epochs = 1500 } = {}) {
  const d = samples[0].features.length;
  const w = new Array(d).fill(0);
  let b = 0;
  const n = samples.length;
  const xs = samples.map((s) => standardizeFeatures(s.features, stats));
  const ys = samples.map((s) => s[key]);
  for (let ep = 0; ep < epochs; ep++) {
    const gw = new Array(d).fill(0);
    let gb = 0;
    for (let k = 0; k < n; k++) {
      let z = b;
      const x = xs[k];
      for (let i = 0; i < d; i++) z += w[i] * x[i];
      const err = sigmoid(z) - ys[k];
      for (let i = 0; i < d; i++) gw[i] += err * x[i];
      gb += err;
    }
    for (let i = 0; i < d; i++) w[i] -= lr * (gw[i] / n + l2 * w[i]);
    b -= lr * (gb / n);
  }
  return { w, b };
}

function predict(s, model) {
  let logit = model.bias;
  for (let k = 0; k < s.features.length; k++) {
    const z =
      (s.features[k] - model.standardization.mean[k]) /
      model.standardization.std[k];
    logit += model.weights[k] * z;
  }
  return sigmoid(logit);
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
    (t) => t >= Math.max(periodStart + 60 * 60 * 1000, firstT + HORIZON_MS) && t <= periodEnd,
  );
  const leads = [];
  const nearestLeads = [];
  const hits = [];
  let cursor = 0;
  for (const T of evalOnsets) {
    const from = T - HORIZON_MS;
    while (cursor < samples.length && samples[cursor].t < from) cursor++;
    let i = cursor;
    let firstAlert = null;
    let lastAlert = null;
    while (i < samples.length && samples[i].t < T) {
      if (scores[i] >= thr) {
        if (firstAlert === null) firstAlert = samples[i].t;
        lastAlert = samples[i].t;
      }
      i++;
    }
    if (firstAlert !== null) {
      hits.push(T);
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
    hits: hits.length,
    misses: evalOnsets.length - hits.length,
    hitRate: evalOnsets.length ? round(hits.length / evalOnsets.length) : null,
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

// ----- Run -----
const yearData = {};
for (const year of YEARS) {
  const { rows, al1, t1 } = loadYear(year);
  const alOnsets = findOnsets(t1, al1);
  const smlOnsets = parseSmlOnsets(year);
  const samples = buildSamples(rows);
  labelSamples(samples, alOnsets, "yAL");
  labelSamples(samples, smlOnsets, "ySML");
  yearData[year] = { samples, alOnsets, smlOnsets, start: Date.UTC(year, 0, 1), end: Date.UTC(year + 1, 0, 1) };
  console.log(
    year,
    "samples:", samples.length,
    "AL onsets:", alOnsets.length,
    "SML onsets:", smlOnsets.length,
    "AL base:", round(samples.reduce((a, s) => a + s.yAL, 0) / samples.length, 3),
    "SML base:", round(samples.reduce((a, s) => a + s.ySML, 0) / samples.length, 3),
  );
}

const trainSamples = yearData[2001].samples;
const stats = computeStats(trainSamples);

const models = {};
for (const variant of [
  { id: "AL", key: "yAL" },
  { id: "SML", key: "ySML" },
]) {
  const { w, b } = trainLogistic(trainSamples, stats, variant.key);
  const model = {
    version: "1.0.0-sml",
    type: "logistic_regression",
    target: "substorm onset within 60 min",
    onsetDefinition:
      variant.id === "AL"
        ? "Newell & Gjerloev (2011) criteria applied to 1-min AL (WDC Kyoto via OMNI)"
        : "Official SuperMAG Newell & Gjerloev (2011) onset list (determined from 1-min SML)",
    features: FEATURE_NAMES,
    standardization: {
      mean: stats.mean.map((x) => +x.toPrecision(6)),
      std: stats.std.map((x) => +x.toPrecision(6)),
    },
    weights: w.map((x) => +x.toPrecision(6)),
    bias: +b.toPrecision(6),
    training: {
      period: "2001-01-01 to 2001-12-31 (OMNI 5-min; onsets as stated above)",
      samples: trainSamples.length,
      baseRate: round(trainSamples.reduce((a, s) => a + s[variant.key], 0) / trainSamples.length),
      positives: trainSamples.reduce((a, s) => a + s[variant.key], 0),
    },
  };
  models[variant.id] = model;
  console.log(
    "trained",
    variant.id,
    "bias", round(b),
    "top weights", Object.fromEntries(FEATURE_NAMES.map((n, i) => [n, round(w[i], 3)])),
  );
}

function scoreSamples(samples, model) {
  return samples.map((s) => predict(s, model));
}

function aucScores(samples, scores, key) {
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

function evaluateScores(samples, scores, onsets, key, periodStart, periodEnd) {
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
    auc: round(aucScores(samples, scores, key)),
    brier: round(brier / samples.length),
    atPrimaryThreshold: {
      ...thresholdMetrics(scores, samples, key, PRIMARY_THRESHOLD),
      events: eventStats(scores, samples, onsets, key, PRIMARY_THRESHOLD, periodStart, periodEnd),
    },
  };
}

function evaluateAll(testSamples, testAlOnsets, testSmlOnsets, testStart, testEnd) {
  const result = {};
  for (const modelId of ["AL", "SML"]) {
    const scores = scoreSamples(testSamples, models[modelId]);
    result[modelId] = {
      trainedOn: modelId,
      testAL: evaluateScores(testSamples, scores, testAlOnsets, "yAL", testStart, testEnd),
      testSML: evaluateScores(testSamples, scores, testSmlOnsets, "ySML", testStart, testEnd),
      thresholdSweep: {
        AL: THRESHOLDS.map((thr) => ({
          ...thresholdMetrics(scores, testSamples, "yAL", thr),
          events: eventStats(scores, testSamples, testAlOnsets, "yAL", thr, testStart, testEnd),
        })),
        SML: THRESHOLDS.map((thr) => ({
          ...thresholdMetrics(scores, testSamples, "ySML", thr),
          events: eventStats(scores, testSamples, testSmlOnsets, "ySML", thr, testStart, testEnd),
        })),
      },
    };
  }
  return result;
}

// Pooled 2002-2004
const testSamples = [];
const testAlOnsets = [];
const testSmlOnsets = [];
for (const year of TEST_YEARS) {
  const d = yearData[year];
  testSamples.push(...d.samples);
  testAlOnsets.push(...d.alOnsets);
  testSmlOnsets.push(...d.smlOnsets);
}
testSamples.sort((a, b) => a.t - b.t);
testAlOnsets.sort((a, b) => a - b);
testSmlOnsets.sort((a, b) => a - b);
const testStart = Date.UTC(TEST_YEARS[0], 0, 1);
const testEnd = Date.UTC(TEST_YEARS[TEST_YEARS.length - 1] + 1, 0, 1);

const pooled = evaluateAll(testSamples, testAlOnsets, testSmlOnsets, testStart, testEnd);

// Fair comparison at the same alert volume: choose the SML-model threshold so that
// it produces the same number of alert steps as the AL model at threshold 0.5.
const scoresAL = scoreSamples(testSamples, models.AL);
const scoresSML = scoreSamples(testSamples, models.SML);
const targetAlerts = scoresAL.filter((p) => p >= PRIMARY_THRESHOLD).length;
const sortedSML = scoresSML.slice().sort((a, b) => b - a);
const matchedSMLThreshold = round(sortedSML[Math.min(targetAlerts, sortedSML.length) - 1], 4);
const matchedOperatingPoint = {
  note:
    "Gleiches Alarmvolumen: Schwelle des SML-Modells so gewählt, dass es auf 2002-2004 gleich viele Alarm-Schritte erzeugt wie das AL-Modell bei Schwelle 0,5.",
  alModelThreshold: PRIMARY_THRESHOLD,
  smlModelThreshold: matchedSMLThreshold,
  alertSamples: targetAlerts,
  alModel: {
    evalAL: {
      ...thresholdMetrics(scoresAL, testSamples, "yAL", PRIMARY_THRESHOLD),
      events: eventStats(scoresAL, testSamples, testAlOnsets, "yAL", PRIMARY_THRESHOLD, testStart, testEnd),
    },
    evalSML: {
      ...thresholdMetrics(scoresAL, testSamples, "ySML", PRIMARY_THRESHOLD),
      events: eventStats(scoresAL, testSamples, testSmlOnsets, "ySML", PRIMARY_THRESHOLD, testStart, testEnd),
    },
  },
  smlModel: {
    evalAL: {
      ...thresholdMetrics(scoresSML, testSamples, "yAL", matchedSMLThreshold),
      events: eventStats(scoresSML, testSamples, testAlOnsets, "yAL", matchedSMLThreshold, testStart, testEnd),
    },
    evalSML: {
      ...thresholdMetrics(scoresSML, testSamples, "ySML", matchedSMLThreshold),
      events: eventStats(scoresSML, testSamples, testSmlOnsets, "ySML", matchedSMLThreshold, testStart, testEnd),
    },
  },
};

const byYear = {};
for (const year of YEARS) {
  const d = yearData[year];
  byYear[year] = evaluateAll(d.samples, d.alOnsets, d.smlOnsets, d.start, d.end);
}

// Training-year fit of the AL model must match the saved AL model weights (sanity check).
const model = models.AL;
const alCheck = evaluateScores(
  trainSamples,
  scoreSamples(trainSamples, model),
  yearData[2001].alOnsets,
  "yAL",
  yearData[2001].start,
  yearData[2001].end,
);

const out = {
  generatedAt: new Date().toISOString(),
  description:
    "Vergleich: Wahrscheinlichkeitsmodell trainiert auf AL-Onsets (2001) vs. trainiert auf SML-Onsets (2001). Geprüft auf 2002-2004 (außerhalb des Trainings) gegen AL- und SML-Onset-Listen.",
  method: {
    probability: "Logistische Regression, Merkmale wie src/lib/probabilistic.ts (4 h Vorgeschichte)",
    training: "2001, gleiche Lernrate, Regularisierung und Epochen für beide Varianten",
    alOnsets: "Newell & Gjerloev (2011) Kriterien auf 1-min-AL (OMNI_HRO_1MIN, WDC Kyoto)",
    smlOnsets:
      "Offizielle Newell-&-Gjerloev-(2011)-Onset-Liste von SuperMAG, bestimmt aus dem 1-min-SML-Index",
    primaryThreshold: PRIMARY_THRESHOLD,
    thresholds: THRESHOLDS,
    horizonMinutes: 60,
    liveNote:
      "OMNI ist auf die Magnetopause zeitverschoben. Die Live-App nutzt L1-Daten; dort kommt die Laufzeit zur Erde (ca. 30-60 min) zur Vorlaufzeit hinzu bzw. ist vor der Erdzeit abzuziehen.",
  },
  models: {
    AL: {
      onsetDefinition: models.AL.onsetDefinition,
      weights: Object.fromEntries(FEATURE_NAMES.map((n, i) => [n, models.AL.weights[i]])),
      bias: models.AL.bias,
      standardization: models.AL.standardization,
      training: models.AL.training,
    },
    SML: {
      onsetDefinition: models.SML.onsetDefinition,
      weights: Object.fromEntries(FEATURE_NAMES.map((n, i) => [n, models.SML.weights[i]])),
      bias: models.SML.bias,
      standardization: models.SML.standardization,
      training: models.SML.training,
    },
  },
  sanityCheckAL2001: {
    note: "Kontrolle: AL-Modell auf 2001 (Training) muss den gespeicherten Trainingswerten entsprechen.",
    auc: alCheck.auc,
    brier: alCheck.brier,
    tpr: alCheck.atPrimaryThreshold.tpr,
    fpr: alCheck.atPrimaryThreshold.fpr,
  },
  pooled,
  matchedOperatingPoint,
  byYear,
};

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
writeFileSync(OUT_MODEL, JSON.stringify(models.SML, null, 2) + "\n");
console.log("wrote", OUT);
console.log("wrote", OUT_MODEL);
console.log("MATCHED", JSON.stringify(matchedOperatingPoint, null, 1));
for (const modelId of ["AL", "SML"]) {
  for (const key of ["testAL", "testSML"]) {
    const r = pooled[modelId][key];
    console.log(
      `POOLED model=${modelId} eval=${key}`,
      "AUC", r.auc,
      "Brier", r.brier,
      "TPR", r.atPrimaryThreshold.tpr,
      "FPR", r.atPrimaryThreshold.fpr,
      "prec", r.atPrimaryThreshold.precision,
      "TSS", r.atPrimaryThreshold.tss,
      "hitRate", r.atPrimaryThreshold.events.hitRate,
      "falseEp/day", r.atPrimaryThreshold.events.falseAlertEpisodesPerDay,
      "leadMed", r.atPrimaryThreshold.events.leadMedianMin,
    );
  }
}
