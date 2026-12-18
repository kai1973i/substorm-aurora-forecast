/**
 * Train the probabilistic substorm-onset model (logistic regression).
 *
 * Data (download from NASA CDAWeb HAPI, see README):
 *   OMNI_HRO_1MIN  AL_INDEX             -> /tmp/omni/al1m_YYYY.csv
 *   OMNI_HRO_5MIN  BY_GSM,BZ_GSM,flow_speed,Vx,proton_density,T,AL_INDEX
 *                                       -> /tmp/omni/omni_YYYY.csv
 *
 * Onsets: Newell & Gjerloev (2011) criteria applied to the 1-min AL index.
 * Target: onset occurs within the next 60 minutes.
 * Split:  train = 2001, test = 2002 (chronological, no shuffling).
 *
 * Run:  node scripts/train-probabilistic.mjs /tmp/omni
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const DIR = process.argv[2] ?? "/tmp/omni";
const OUT = "src/lib/probabilistic-model.json";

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
  // 1-min AL: time,AL
  const al1mRows = readCsv(`${DIR}/al1m_${year}.csv`, 2);
  const al1 = al1mRows.map((r) => clean(r.vals[0], 99999, 9999));
  const t1 = al1mRows.map((r) => r.t);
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
  // indices [from, to)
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
    const t = rows[i].t;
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
    samples.push({ t, features });
  }
  return samples;
}

function labelSamples(samples, onsets) {
  // Two-pointer: y = 1 if onset in (t, t + 60 min].
  let j = 0;
  const horizon = 60 * 60 * 1000;
  for (const s of samples) {
    while (j < onsets.length && onsets[j] <= s.t) j++;
    s.y = j < onsets.length && onsets[j] <= s.t + horizon ? 1 : 0;
  }
}

function sigmoid(z) {
  return 1 / (1 + Math.exp(-z));
}

function dot(w, x, b) {
  let z = b;
  for (let i = 0; i < w.length; i++) z += w[i] * x[i];
  return z;
}

function standardize(samples, stats) {
  for (const s of samples) {
    s.x = s.features.map((v, i) => (v - stats.mean[i]) / stats.std[i]);
  }
}

function computeStats(samples) {
  const d = samples[0].features.length;
  const mean = new Array(d).fill(0);
  const std = new Array(d).fill(0);
  for (const s of samples) for (let i = 0; i < d; i++) mean[i] += s.features[i];
  for (let i = 0; i < d; i++) mean[i] /= samples.length;
  for (const s of samples)
    for (let i = 0; i < d; i++) std[i] += (s.features[i] - mean[i]) ** 2;
  for (let i = 0; i < d; i++) std[i] = Math.sqrt(std[i] / samples.length) || 1;
  return { mean, std };
}

function trainLogistic(samples, { l2 = 1e-3, lr = 0.5, epochs = 1500 } = {}) {
  const d = samples[0].x.length;
  const w = new Array(d).fill(0);
  let b = 0;
  const n = samples.length;
  for (let ep = 0; ep < epochs; ep++) {
    const gw = new Array(d).fill(0);
    let gb = 0;
    for (const s of samples) {
      const p = sigmoid(dot(w, s.x, b));
      const err = p - s.y;
      for (let i = 0; i < d; i++) gw[i] += err * s.x[i];
      gb += err;
    }
    for (let i = 0; i < d; i++) {
      w[i] -= lr * (gw[i] / n + l2 * w[i]);
    }
    b -= lr * (gb / n);
  }
  return { w, b };
}

function auc(samples, w, b) {
  const pairs = samples
    .map((s) => ({ score: sigmoid(dot(w, s.x, b)), y: s.y }))
    .sort((a, c) => a.score - c.score);
  // rank-sum with ties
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

function evaluate(samples, w, b, threshold = 0.5) {
  let brier = 0;
  let tp = 0, fp = 0, tn = 0, fn = 0;
  for (const s of samples) {
    const p = sigmoid(dot(w, s.x, b));
    brier += (p - s.y) ** 2;
    if (p >= threshold) {
      if (s.y === 1) tp++;
      else fp++;
    } else if (s.y === 1) fn++;
    else tn++;
  }
  const n = samples.length;
  const tpr = tp / (tp + fn);
  const fpr = fp / (fp + tn);
  return {
    n,
    baseRate: +(samples.reduce((a, s) => a + s.y, 0) / n).toFixed(4),
    auc: +auc(samples, w, b).toFixed(4),
    brier: +(brier / n).toFixed(4),
    tss: +(tpr - fpr).toFixed(4),
    tpr: +tpr.toFixed(4),
    fpr: +fpr.toFixed(4),
    threshold,
  };
}

const yearData = {};
for (const year of [2001, 2002]) {
  const { rows, al1, t1 } = loadYear(year);
  const onsets = findOnsets(t1, al1);
  const samples = buildSamples(rows);
  labelSamples(samples, onsets);
  yearData[year] = { onsets, samples };
  console.log(
    year,
    "onsets:",
    onsets.length,
    "samples:",
    samples.length,
    "positive rate:",
    (samples.reduce((a, s) => a + s.y, 0) / samples.length).toFixed(3),
  );
}

const train = yearData[2001].samples;
const test = yearData[2002].samples;
const stats = computeStats(train);
standardize(train, stats);
standardize(test, stats);
const { w, b } = trainLogistic(train);
const trainMetrics = evaluate(train, w, b);
const testMetrics = evaluate(test, w, b);

console.log("TRAIN", trainMetrics);
console.log("TEST ", testMetrics);
console.log("weights", Object.fromEntries(FEATURE_NAMES.map((n, i) => [n, +w[i].toFixed(4)])));
console.log("bias", +b.toFixed(4));

const model = {
  version: "1.0.0",
  type: "logistic_regression",
  target: "substorm onset within 60 min",
  onsetDefinition: "Newell & Gjerloev (2011) criteria applied to 1-min AL (WDC Kyoto via OMNI)",
  features: FEATURE_NAMES,
  standardization: { mean: stats.mean.map((x) => +x.toPrecision(6)), std: stats.std.map((x) => +x.toPrecision(6)) },
  weights: w.map((x) => +x.toPrecision(6)),
  bias: +b.toPrecision(6),
  training: {
    period: "2001-01-01 to 2001-12-31 (OMNI 5-min; onsets from OMNI 1-min AL)",
    samples: trainMetrics.n,
    baseRate: trainMetrics.baseRate,
  },
  validation: {
    period: "2002-01-01 to 2002-12-31 (chronological hold-out)",
    ...testMetrics,
  },
  trainMetrics,
  dataSource: "NASA CDAWeb HAPI: OMNI_HRO_1MIN AL_INDEX, OMNI_HRO_5MIN BY_GSM/BZ_GSM/flow_speed/Vx/proton_density",
};
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(model, null, 2) + "\n");
console.log("wrote", OUT);
