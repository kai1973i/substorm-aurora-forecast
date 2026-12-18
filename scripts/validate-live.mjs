/**
 * Backtest of the live probabilistic forecast against SML and AL onsets.
 *
 * Replays the live pipeline on OMNI 5-minute data (2001-2004):
 *   - same 10 features and logistic model as src/lib/probabilistic.ts
 *   - prediction at every 5-min step: P(onset within the next 60 min)
 *   - target onsets:
 *       AL  = Newell & Gjerloev (2011) criteria on 1-min AL (OMNI)
 *       SML = official Newell & Gjerloev (2011) onset list from SuperMAG
 *             (determined from the 1-min SML index)
 *   Model training: 2001 only. 2002-2004 are out-of-sample years.
 *
 * Data (download into DIR, default /tmp/omni):
 *   omni_YYYY.csv        OMNI_HRO_5MIN  BY_GSM,BZ_GSM,flow_speed,Vx,proton_density,T,AL_INDEX
 *   al1m_YYYY.csv        OMNI_HRO_1MIN  AL_INDEX
 *   sml_newell_YYYY.txt  SuperMAG substorm list (Newell & Gjerloev 2011, list=newell)
 *
 * Run:  node scripts/validate-live.mjs /tmp/omni
 * Writes public/data/validation-live.json
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const DIR = process.argv[2] ?? "/tmp/omni";
const OUT = "public/data/validation-live.json";
const YEARS = [2001, 2002, 2003, 2004];
const TEST_YEARS = [2002, 2003, 2004];
const PRIMARY_THRESHOLD = 0.5;
const THRESHOLDS = [0.2, 0.3, 0.4, 0.5, 0.6];
const HORIZON_MS = 60 * 60 * 1000;
const STEP_MS = 5 * 60 * 1000;

const model = JSON.parse(readFileSync("src/lib/probabilistic-model.json", "utf8"));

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
    n: clean(r.vals[4], 999.99, 999),
  }));
  // 1-min AL: time,AL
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

// ----- Feature extraction: MUST match src/lib/probabilistic.ts and training script -----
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
    let logit = model.bias;
    for (let k = 0; k < features.length; k++) {
      const z =
        (features[k] - model.standardization.mean[k]) /
        model.standardization.std[k];
      logit += model.weights[k] * z;
    }
    samples.push({ t: rows[i].t, p: sigmoid(logit), yAL: 0, ySML: 0 });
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

// ----- Metrics -----
function auc(samples, key) {
  const pairs = samples
    .map((s) => ({ score: s.p, y: s[key] }))
    .sort((a, b) => a.score - b.score);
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

function thresholdMetrics(samples, key, thr) {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  for (const s of samples) {
    const alert = s.p >= thr;
    if (s[key] === 1) {
      if (alert) tp++;
      else fn++;
    } else if (alert) fp++;
    else tn++;
  }
  const recall = tp + fn > 0 ? tp / (tp + fn) : null; // Trefferquote (Onset-Samples)
  const fpr = fp + tn > 0 ? fp / (fp + tn) : null; // Fehlalarmquote
  const precision = tp + fp > 0 ? tp / (tp + fp) : null; // Anteil korrekter Alarme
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

/** Event-based statistics for one onset list and one alert threshold. */
function eventStats(samples, onsets, key, thr, periodStart, periodEnd) {
  // Evaluable onsets: inside the period and with a complete 60-min sample window.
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
      if (samples[i].p >= thr) {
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

  // Alert episodes: consecutive alert samples, gaps <= 30 min belong to one episode.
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
      if (s[key] === 1) epHasTp = true;
      lastAlertT = s.t;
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
    leadMinMin: leads.length ? round(leads[0], 1) : null,
    leadMaxMin: leads.length ? round(leads[leads.length - 1], 1) : null,
    nearestLeadMedianMin: round(quantile(nearestLeads, 0.5), 1),
    alertEpisodes: episodes,
    falseAlertEpisodes: falseEpisodes,
    falseAlertEpisodesPerDay: round(falseEpisodes / days, 3),
    alertEpisodesHitRate: episodes ? round((episodes - falseEpisodes) / episodes) : null,
  };
}

function evaluate(samples, onsets, key, periodStart, periodEnd) {
  let brier = 0;
  let positives = 0;
  for (const s of samples) {
    brier += (s.p - s[key]) ** 2;
    if (s[key] === 1) positives++;
  }
  return {
    n: samples.length,
    positives,
    baseRate: round(positives / samples.length),
    auc: round(auc(samples, key)),
    brier: round(brier / samples.length),
    calibration: calibrationBins(samples, key),
    atPrimaryThreshold: {
      ...thresholdMetrics(samples, key, PRIMARY_THRESHOLD),
      events: eventStats(samples, onsets, key, PRIMARY_THRESHOLD, periodStart, periodEnd),
    },
  };
}

function calibrationBins(samples, key, binCount = 10) {
  const bins = Array.from({ length: binCount }, () => ({
    predicted: 0,
    observed: 0,
    count: 0,
  }));
  for (const sample of samples) {
    const index = Math.min(binCount - 1, Math.floor(sample.p * binCount));
    const bin = bins[index];
    bin.predicted += sample.p;
    bin.observed += sample[key];
    bin.count++;
  }
  return bins.flatMap((bin, index) => {
    if (!bin.count) return [];
    const rate = bin.observed / bin.count;
    const z = 1.96;
    const z2 = z * z;
    const denominator = 1 + z2 / bin.count;
    const center = (rate + z2 / (2 * bin.count)) / denominator;
    const halfWidth =
      (z *
        Math.sqrt(
          (rate * (1 - rate)) / bin.count +
            z2 / (4 * bin.count * bin.count),
        )) /
      denominator;
    return [{
      from: round(index / binCount, 2),
      to: round((index + 1) / binCount, 2),
      n: bin.count,
      meanPredicted: round(bin.predicted / bin.count, 4),
      observedRate: round(rate, 4),
      observedLower95: round(Math.max(0, center - halfWidth), 4),
      observedUpper95: round(Math.min(1, center + halfWidth), 4),
    }];
  });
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
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year + 1, 0, 1);
  yearData[year] = { samples, alOnsets, smlOnsets, start, end };
  console.log(
    year,
    "samples:",
    samples.length,
    "AL onsets:",
    alOnsets.length,
    "SML onsets:",
    smlOnsets.length,
  );
}

// SML/AL agreement within +/- 10 min
function overlapCount(a, b, tolMs = 10 * 60 * 1000) {
  let j = 0;
  let c = 0;
  for (const t of a) {
    while (j < b.length && b[j] < t - tolMs) j++;
    if (j < b.length && Math.abs(b[j] - t) <= tolMs) c++;
  }
  return c;
}

const byYear = {};
for (const year of YEARS) {
  const d = yearData[year];
  byYear[year] = {
    period: { start: new Date(d.start).toISOString(), end: new Date(d.end).toISOString() },
    alOnsets: d.alOnsets.length,
    smlOnsets: d.smlOnsets.length,
    smlMatchedByAl10min: overlapCount(d.smlOnsets, d.alOnsets),
    alMatchedBySml10min: overlapCount(d.alOnsets, d.smlOnsets),
    AL: evaluate(d.samples, d.alOnsets, "yAL", d.start, d.end),
    SML: evaluate(d.samples, d.smlOnsets, "ySML", d.start, d.end),
  };
}

const testSamples = [];
const testAlOnsets = [];
const testSmlOnsets = [];
let testStart = Date.UTC(TEST_YEARS[0], 0, 1);
let testEnd = Date.UTC(TEST_YEARS[TEST_YEARS.length - 1] + 1, 0, 1);
for (const year of TEST_YEARS) {
  const d = yearData[year];
  testSamples.push(...d.samples);
  testAlOnsets.push(...d.alOnsets);
  testSmlOnsets.push(...d.smlOnsets);
}
testSamples.sort((a, b) => a.t - b.t);
testAlOnsets.sort((a, b) => a - b);
testSmlOnsets.sort((a, b) => a - b);

const pooled = {
  period: { start: new Date(testStart).toISOString(), end: new Date(testEnd).toISOString() },
  days: TEST_YEARS.length * 365 + 1, // 2004 is a leap year
  AL: evaluate(testSamples, testAlOnsets, "yAL", testStart, testEnd),
  SML: evaluate(testSamples, testSmlOnsets, "ySML", testStart, testEnd),
  thresholdSweep: {
    AL: THRESHOLDS.map((thr) => ({
      ...thresholdMetrics(testSamples, "yAL", thr),
      events: eventStats(testSamples, testAlOnsets, "yAL", thr, testStart, testEnd),
    })),
    SML: THRESHOLDS.map((thr) => ({
      ...thresholdMetrics(testSamples, "ySML", thr),
      events: eventStats(testSamples, testSmlOnsets, "ySML", thr, testStart, testEnd),
    })),
  },
};

const out = {
  generatedAt: new Date().toISOString(),
  description:
    "Backtest der Live-Wahrscheinlichkeitsvorhersage (Onset innerhalb 60 min) auf OMNI-5-min-Daten. Training: 2001. Prüfzeitraum: 2002-2004 (außerhalb des Trainings).",
  model: {
    version: model.version,
    type: model.type,
    target: model.target,
    training: model.training,
  },
  method: {
    probability: "Logistische Regression, Merkmale wie src/lib/probabilistic.ts (4 h Vorgeschichte)",
    alOnsets: "Newell & Gjerloev (2011) Kriterien auf 1-min-AL (OMNI_HRO_1MIN, WDC Kyoto)",
    smlOnsets:
      "Offizielle Newell-&-Gjerloev-(2011)-Onset-Liste von SuperMAG, bestimmt aus dem 1-min-SML-Index",
    primaryThreshold: PRIMARY_THRESHOLD,
    thresholds: THRESHOLDS,
    horizonMinutes: 60,
    liveNote:
      "OMNI ist auf die Magnetopause zeitverschoben. Die Live-App nutzt L1-Daten; dort kommt die Laufzeit zur Erde (ca. 30-60 min) zur Vorlaufzeit hinzu bzw. ist vor der Erdzeit abzuziehen.",
  },
  pooled,
  byYear,
};

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
console.log("wrote", OUT);
console.log("POOLED AL ", JSON.stringify(pooled.AL, null, 1));
console.log("POOLED SML", JSON.stringify(pooled.SML, null, 1));
console.log("2002 AL", JSON.stringify(byYear[2002].AL.atPrimaryThreshold));
