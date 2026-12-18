/**
 * Offline check: does a simple magnetometer unrest index add skill to the
 * substorm probability model based on solar wind?
 *
 * Train:      2010-2013 (4 years, common period with historical USGS data)
 * Validation: 2014-2015 (threshold selection only)
 * Test:       2016-2018 (out of sample)
 *
 * Magnetometer data:
 *   FMI IMAGE, 1-minute X, stations KEV, KIL, IVA, MAS, PEL
 *   USGS observatories BRW, CMO, DED, 1-minute X via INTERMAGNET HAPI
 *
 * Unrest index at time t (causal, 30-min window ending at t):
 *   per station: max(X) - min(X) over the last 30 one-minute values
 *   fmi_unrest  = mean over FMI stations with >= 18 valid minutes
 *   usgs_unrest = mean over USGS stations with >= 18 valid minutes
 *   mag_unrest  = mean over all available FMI and USGS stations
 *
 * Run (download magnetometer history first if needed):
 *   node --experimental-strip-types scripts/download-magnetometer-history.mts /tmp/omni
 *   node --experimental-strip-types scripts/compare-magnetometer-index.mts /tmp/omni
 * Writes public/data/validation-magnetometer-index.json.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname } from "node:path";

const DIR = process.argv[2] ?? "/tmp/omni";
const OUT = "public/data/validation-magnetometer-index.json";
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const TRAIN_YEARS = range(2010, 2013);
const VAL_YEARS = [2014, 2015];
const TEST_YEARS = [2016, 2017, 2018];
const ALL_YEARS = [...TRAIN_YEARS, ...VAL_YEARS, ...TEST_YEARS];
const HORIZON_MS = 60 * 60 * 1000;
const PRIMARY_THRESHOLD = 0.5;
const EPOCHS = 1500;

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
const MAG_NAMES = ["fmi_unrest", "usgs_unrest", "mag_unrest"];
const ALL_NAMES = [...BASE_NAMES, ...MAG_NAMES];
const DIM = ALL_NAMES.length;
const FMI_STATIONS = ["KEV", "KIL", "IVA", "MAS", "PEL"];
const USGS_STATIONS = ["BRW", "CMO", "DED"];
const VARIANTS = {
  A: { indices: range(0, 9), names: BASE_NAMES },
  FMI: { indices: [...range(0, 9), 10], names: [...BASE_NAMES, "fmi_unrest"] },
  USGS: { indices: [...range(0, 9), 11], names: [...BASE_NAMES, "usgs_unrest"] },
  MAG: { indices: [...range(0, 9), 12], names: [...BASE_NAMES, "mag_unrest"] },
};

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
  const rows = readCsv(`${DIR}/omni_${year}.csv`, 8).map((r) => ({
    t: r.t,
    by: clean(r.vals[0], 9999.99, 9999),
    bz: clean(r.vals[1], 9999.99, 9999),
    v: clean(r.vals[2], 99999.9, 9999),
    n: clean(r.vals[4], 999.99, 999),
  }));
  const al1mRows = readCsv(`${DIR}/al1m_${year}.csv`, 2);
  return {
    rows,
    al1: al1mRows.map((r) => clean(r.vals[0], 99999, 9999)),
    t1: al1mRows.map((r) => r.t),
  };
}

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

function yearMinutes(year) {
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year + 1, 0, 1);
  return { start, nMin: Math.round((end - start) / 60000) };
}

function loadFmiYear(year) {
  const { start: yearStart, nMin } = yearMinutes(year);
  const arrs = Object.fromEntries(
    FMI_STATIONS.map((s) => [s, new Float64Array(nMin).fill(NaN)]),
  );
  const path = `${DIR}/fmi_1min_${year}.csv`;
  if (!existsSync(path)) throw new Error(`Fehlt: ${path}`);
  const lines = readFileSync(path, "utf8").trim().split(/\r?\n/);
  for (let k = 1; k < lines.length; k++) {
    const p = lines[k].split(",");
    const t = Number(p[0]);
    if (!Number.isFinite(t)) continue;
    const idx = Math.round((t - yearStart) / 60000);
    if (idx < 0 || idx >= nMin) continue;
    for (let j = 0; j < FMI_STATIONS.length; j++) {
      const s = p[j + 1];
      if (s === undefined || s === "") continue;
      const v = Number(s);
      if (Number.isFinite(v) && v < 90000) arrs[FMI_STATIONS[j]][idx] = v;
    }
  }
  return { arrs, yearStart, nMin };
}

function loadUsgsYear(year) {
  const { start: yearStart, nMin } = yearMinutes(year);
  const arrs = {};
  for (const st of USGS_STATIONS) {
    const arr = new Float64Array(nMin).fill(NaN);
    const path = `${DIR}/usgs_1min_${st}_${year}.csv`;
    if (existsSync(path)) {
      const lines = readFileSync(path, "utf8").trim().split(/\r?\n/);
      for (let k = 1; k < lines.length; k++) {
        const p = lines[k].split(",");
        const t = Number(p[0]);
        const v = Number(p[1]);
        if (!Number.isFinite(t) || !Number.isFinite(v) || v >= 90000) continue;
        const idx = Math.round((t - yearStart) / 60000);
        if (idx >= 0 && idx < nMin) arr[idx] = v;
      }
    }
    arrs[st] = arr;
  }
  return { arrs, yearStart, nMin };
}

function stationRange(arr, m) {
  const from = Math.max(0, m - 29);
  let mn = Infinity;
  let mx = -Infinity;
  let cnt = 0;
  for (let k = from; k <= m; k++) {
    const v = arr[k];
    if (Number.isFinite(v)) {
      if (v < mn) mn = v;
      if (v > mx) mx = v;
      cnt++;
    }
  }
  return cnt >= 18 ? mx - mn : NaN;
}

function computeMagFeatures(year, rows) {
  const fmi = loadFmiYear(year);
  const usgs = loadUsgsYear(year);
  const fmiOut = new Float64Array(rows.length).fill(NaN);
  const usgsOut = new Float64Array(rows.length).fill(NaN);
  const magOut = new Float64Array(rows.length).fill(NaN);
  let fmiCov = 0;
  let usgsCov = 0;
  let magCov = 0;
  for (let i = 0; i < rows.length; i++) {
    const t = rows[i].t;
    const m = Math.round((t - fmi.yearStart) / 60000);
    if (m < 0 || m >= fmi.nMin) continue;
    const fRanges = [];
    for (const st of FMI_STATIONS) {
      const r = stationRange(fmi.arrs[st], m);
      if (Number.isFinite(r)) fRanges.push(r);
    }
    const uRanges = [];
    for (const st of USGS_STATIONS) {
      const r = stationRange(usgs.arrs[st], m);
      if (Number.isFinite(r)) uRanges.push(r);
    }
    const fAvg = fRanges.length >= 3 ? fRanges.reduce((a, b) => a + b, 0) / fRanges.length : NaN;
    const uAvg = uRanges.length >= 2 ? uRanges.reduce((a, b) => a + b, 0) / uRanges.length : NaN;
    const all = [...fRanges, ...uRanges];
    const mAvg =
      fRanges.length + uRanges.length >= 5 && fRanges.length >= 2 && uRanges.length >= 1
        ? all.reduce((a, b) => a + b, 0) / all.length
        : NaN;
    fmiOut[i] = fAvg;
    usgsOut[i] = uAvg;
    magOut[i] = mAvg;
    if (Number.isFinite(fAvg)) fmiCov++;
    if (Number.isFinite(uAvg)) usgsCov++;
    if (Number.isFinite(mAvg)) magCov++;
  }
  return { fmiOut, usgsOut, magOut, fmiCov, usgsCov, magCov };
}

function buildYearData(year) {
  const { rows, al1, t1 } = loadOmniYear(year);
  const alOnsets = findOnsets(t1, al1);
  const smlOnsets = parseSmlOnsets(year);
  const mag = computeMagFeatures(year, rows);
  const a = buildBaseArrays(rows);
  const nAll = Math.max(0, rows.length - 48);
  const features = new Float32Array(nAll * DIM);
  const times = new Float64Array(nAll);
  const valid = new Uint8Array(nAll);
  const validBase = new Uint8Array(nAll);
  const validFmi = new Uint8Array(nAll);
  const validUsgs = new Uint8Array(nAll);
  const validMag = new Uint8Array(nAll);
  const yAL = new Uint8Array(nAll);
  const ySML = new Uint8Array(nAll);
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year + 1, 0, 1);
  let jAL = 0;
  let jSML = 0;
  let out = 0;
  let commonOk = 0;
  for (let i = 48; i < rows.length; i++) {
    const t = rows[i].t;
    const base = baseFeaturesAt(a, i);
    const magVals = [mag.fmiOut[i], mag.usgsOut[i], mag.magOut[i]];
    const vals = [...base, ...magVals];
    while (jAL < alOnsets.length && alOnsets[jAL] <= t) jAL++;
    while (jSML < smlOnsets.length && smlOnsets[jSML] <= t) jSML++;
    const pos = out;
    times[pos] = t;
    yAL[pos] = jAL < alOnsets.length && alOnsets[jAL] <= t + HORIZON_MS ? 1 : 0;
    ySML[pos] = jSML < smlOnsets.length && smlOnsets[jSML] <= t + HORIZON_MS ? 1 : 0;
    let baseOk = true;
    for (let k = 0; k < 10; k++) {
      if (Number.isFinite(vals[k])) features[pos * DIM + k] = vals[k];
      else {
        features[pos * DIM + k] = NaN;
        baseOk = false;
      }
    }
    for (let k = 0; k < 3; k++) {
      const v = vals[10 + k];
      if (Number.isFinite(v)) features[pos * DIM + 10 + k] = v;
      else features[pos * DIM + 10 + k] = NaN;
    }
    const fOk = baseOk && Number.isFinite(vals[10]);
    const uOk = baseOk && Number.isFinite(vals[11]);
    const mOk = baseOk && Number.isFinite(vals[12]);
    validBase[pos] = baseOk ? 1 : 0;
    validFmi[pos] = fOk ? 1 : 0;
    validUsgs[pos] = uOk ? 1 : 0;
    validMag[pos] = mOk ? 1 : 0;
    if (baseOk && Number.isFinite(vals[10]) && Number.isFinite(vals[11]) && Number.isFinite(vals[12])) {
      valid[pos] = 1;
      commonOk++;
    }
    out++;
  }
  console.log(
    year,
    "rows", rows.length,
    "samples", nAll,
    "common", commonOk,
    "base", validBase.reduce((x, v) => x + v, 0),
    "fmi", validFmi.reduce((x, v) => x + v, 0),
    "usgs", validUsgs.reduce((x, v) => x + v, 0),
    "magRows", mag.magCov,
    "AL", alOnsets.length,
    "SML", smlOnsets.length,
  );
  return {
    n: nAll,
    features,
    times,
    valid,
    validBase,
    validFmi,
    validUsgs,
    validMag,
    yAL,
    ySML,
    alOnsets,
    smlOnsets,
    start,
    end,
    omniRows: rows.length,
    magRows: { fmi: mag.fmiCov, usgs: mag.usgsCov, mag: mag.magCov },
  };
}

// ----- Data loading -----
if (!existsSync(`${DIR}/omni_${ALL_YEARS[0]}.csv`)) {
  throw new Error(`OMNI-Dateien fehlen in ${DIR}`);
}
const yearData = {};
for (const year of ALL_YEARS) yearData[year] = buildYearData(year);

// ----- Training on flat matrices -----
function makeTrainSet(years, indices, key) {
  let n = 0;
  for (const y of years) {
    const d = yearData[y];
    for (let i = 0; i < d.n; i++) if (d.valid[i] === 1) n++;
  }
  const dim = indices.length;
  const meanV = new Float64Array(dim);
  for (const y of years) {
    const d = yearData[y];
    for (let i = 0; i < d.n; i++) {
      if (d.valid[i] !== 1) continue;
      const off = i * DIM;
      for (let k = 0; k < dim; k++) meanV[k] += d.features[off + indices[k]];
    }
  }
  for (let k = 0; k < dim; k++) meanV[k] /= n;
  const stdV = new Float64Array(dim);
  for (const y of years) {
    const d = yearData[y];
    for (let i = 0; i < d.n; i++) {
      if (d.valid[i] !== 1) continue;
      const off = i * DIM;
      for (let k = 0; k < dim; k++) {
        const x = d.features[off + indices[k]] - meanV[k];
        stdV[k] += x * x;
      }
    }
  }
  for (let k = 0; k < dim; k++) stdV[k] = Math.sqrt(stdV[k] / n) || 1;
  const X = new Float32Array(n * dim);
  const Y = new Uint8Array(n);
  let pos = 0;
  for (const y of years) {
    const d = yearData[y];
    for (let i = 0; i < d.n; i++) {
      if (d.valid[i] !== 1) continue;
      const off = i * DIM;
      const dst = pos * dim;
      for (let k = 0; k < dim; k++) X[dst + k] = (d.features[off + indices[k]] - meanV[k]) / stdV[k];
      Y[pos] = d[key][i];
      pos++;
    }
  }
  return { X, Y, n, mean: meanV, std: stdV };
}

function trainLogistic(X, Y, n, dim, { l2 = 1e-3, lr = 0.5, epochs = EPOCHS } = {}) {
  const w = new Float64Array(dim);
  let b = 0;
  const gw = new Float64Array(dim);
  for (let ep = 0; ep < epochs; ep++) {
    gw.fill(0);
    let gb = 0;
    for (let k = 0; k < n; k++) {
      const off = k * dim;
      let z = b;
      for (let i = 0; i < dim; i++) z += w[i] * X[off + i];
      const err = 1 / (1 + Math.exp(-z)) - Y[k];
      for (let i = 0; i < dim; i++) gw[i] += err * X[off + i];
      gb += err;
    }
    for (let i = 0; i < dim; i++) w[i] -= lr * (gw[i] / n + l2 * w[i]);
    b -= lr * (gb / n);
  }
  return { w, b };
}

const models = {};
for (const [id, spec] of Object.entries(VARIANTS)) {
  console.log("training", id, "...");
  const started = Date.now();
  const train = makeTrainSet(TRAIN_YEARS, spec.indices, "yAL");
  const { w, b } = trainLogistic(train.X, train.Y, train.n, spec.indices.length);
  models[id] = {
    id,
    indices: spec.indices,
    names: spec.names,
    w,
    b,
    mean: train.mean,
    std: train.std,
    n: train.n,
  };
  console.log(
    "trained",
    id,
    "n", train.n,
    "bias", +b.toFixed(4),
    "in", ((Date.now() - started) / 1000).toFixed(1), "s",
    "top",
    Object.fromEntries(spec.names.map((nm, i) => [nm, +w[i].toFixed(3)]).sort((a, c) => Math.abs(c[1]) - Math.abs(a[1])).slice(0, 4)),
  );
  train.X = null;
  train.Y = null;
}

// ----- Evaluation sets (common: all 13 features finite) -----
function buildSet(years) {
  const samples = [];
  const refs = [];
  for (const y of years) {
    const d = yearData[y];
    for (let i = 0; i < d.n; i++) {
      if (d.valid[i] !== 1) continue;
      samples.push({ t: d.times[i], yAL: d.yAL[i], ySML: d.ySML[i] });
      refs.push([y, i]);
    }
  }
  const onsetsAL = years.flatMap((y) => yearData[y].alOnsets).sort((a, b) => a - b);
  const onsetsSML = years.flatMap((y) => yearData[y].smlOnsets).sort((a, b) => a - b);
  return {
    samples,
    refs,
    onsetsAL,
    onsetsSML,
    start: Date.UTC(years[0], 0, 1),
    end: Date.UTC(years[years.length - 1] + 1, 0, 1),
  };
}

function scoreSet(set, model) {
  const indices = model.indices;
  const dim = indices.length;
  const out = new Float64Array(set.samples.length);
  for (let k = 0; k < set.samples.length; k++) {
    const [y, i] = set.refs[k];
    const d = yearData[y];
    const off = i * DIM;
    let z = model.b;
    for (let j = 0; j < dim; j++) z += model.w[j] * ((d.features[off + indices[j]] - model.mean[j]) / model.std[j]);
    out[k] = 1 / (1 + Math.exp(-z));
  }
  return out;
}

function rawFeature(set, idx) {
  const out = new Float64Array(set.samples.length);
  for (let k = 0; k < set.samples.length; k++) {
    const [y, i] = set.refs[k];
    out[k] = yearData[y].features[i * DIM + idx];
  }
  return out;
}

// ----- Metrics (same definitions as Phase 1/2) -----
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
  let rankSum = 0, i = 0, pos = 0, neg = 0;
  while (i < pairs.length) {
    let j = i;
    while (j < pairs.length && pairs[j].score === pairs[i].score) j++;
    const avgRank = (i + 1 + j) / 2;
    for (let k = i; k < j; k++) {
      if (pairs[k].y === 1) { rankSum += avgRank; pos++; } else neg++;
    }
    i = j;
  }
  if (pos === 0 || neg === 0) return NaN;
  return (rankSum - (pos * (pos + 1)) / 2) / (pos * neg);
}
function thresholdMetrics(scores, samples, key, thr) {
  let tp = 0, fp = 0, tn = 0, fn = 0;
  for (let i = 0; i < samples.length; i++) {
    const alert = scores[i] >= thr;
    if (samples[i][key] === 1) { if (alert) tp++; else fn++; }
    else if (alert) fp++; else tn++;
  }
  const recall = tp + fn > 0 ? tp / (tp + fn) : null;
  const fpr = fp + tn > 0 ? fp / (fp + tn) : null;
  const precision = tp + fp > 0 ? tp / (tp + fp) : null;
  return {
    threshold: thr, tp, fp, tn, fn,
    tpr: round(recall), fpr: round(fpr), precision: round(precision),
    falseDiscoveryRate: precision === null ? null : round(1 - precision),
    tss: recall === null || fpr === null ? null : round(recall - fpr),
    alertSamples: tp + fp,
    alertHours: round(((tp + fp) * 5) / 60, 1),
  };
}
function eventStats(scores, samples, onsets, key, thr, periodStart, periodEnd) {
  const firstT = samples[0].t;
  const evalOnsets = onsets.filter((t) => t >= Math.max(periodStart + HORIZON_MS, firstT + HORIZON_MS) && t <= periodEnd);
  const leads = [], nearestLeads = [];
  let hits = 0, hitsLead15 = 0, cursor = 0;
  for (const T of evalOnsets) {
    const from = T - HORIZON_MS;
    while (cursor < samples.length && samples[cursor].t < from) cursor++;
    let i = cursor, firstAlert = null, lastAlert = null, hasLead15 = false;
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
  let episodes = 0, falseEpisodes = 0, inEp = false, epHasTp = false, lastAlertT = -Infinity;
  for (let i = 0; i < samples.length; i++) {
    if (scores[i] >= thr) {
      if (!inEp || samples[i].t - lastAlertT > 30 * 60 * 1000) {
        if (inEp && !epHasTp) falseEpisodes++;
        episodes++; inEp = true; epHasTp = false;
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
    hits, misses: evalOnsets.length - hits,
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
function evaluateScores(samples, scores, onsets, key, periodStart, periodEnd, thr) {
  let brier = 0, positives = 0;
  for (let i = 0; i < samples.length; i++) {
    brier += (scores[i] - samples[i][key]) ** 2;
    if (samples[i][key] === 1) positives++;
  }
  return {
    n: samples.length, positives, baseRate: round(positives / samples.length),
    auc: round(auc(samples, scores, key)), brier: round(brier / samples.length),
    threshold: thr,
    ...thresholdMetrics(scores, samples, key, thr),
    events: eventStats(scores, samples, onsets, key, thr, periodStart, periodEnd),
  };
}

const valSet = buildSet(VAL_YEARS);
const testSet = buildSet(TEST_YEARS);
console.log("validation samples:", valSet.samples.length, "test samples:", testSet.samples.length);

const valScores = {};
const testScores = {};
for (const id of Object.keys(VARIANTS)) {
  valScores[id] = scoreSet(valSet, models[id]);
  testScores[id] = scoreSet(testSet, models[id]);
}

const targetValAlerts = valScores.A.filter((p) => p >= PRIMARY_THRESHOLD).length;
const thresholds = {};
const valMatched = {};
for (const id of Object.keys(VARIANTS)) {
  const sorted = Array.from(valScores[id]).sort((a, b) => b - a);
  const thr = round(sorted[Math.min(targetValAlerts, sorted.length) - 1] ?? PRIMARY_THRESHOLD, 6);
  thresholds[id] = thr;
  valMatched[id] = {
    threshold: thr,
    AL: evaluateScores(valSet.samples, valScores[id], valSet.onsetsAL, "yAL", valSet.start, valSet.end, thr),
    SML: evaluateScores(valSet.samples, valScores[id], valSet.onsetsSML, "ySML", valSet.start, valSet.end, thr),
  };
}

const valAt05 = {};
const testAt05 = {};
const testMatched = {};
for (const id of Object.keys(VARIANTS)) {
  valAt05[id] = {
    AL: evaluateScores(valSet.samples, valScores[id], valSet.onsetsAL, "yAL", valSet.start, valSet.end, PRIMARY_THRESHOLD),
    SML: evaluateScores(valSet.samples, valScores[id], valSet.onsetsSML, "ySML", valSet.start, valSet.end, PRIMARY_THRESHOLD),
  };
  testAt05[id] = {
    AL: evaluateScores(testSet.samples, testScores[id], testSet.onsetsAL, "yAL", testSet.start, testSet.end, PRIMARY_THRESHOLD),
    SML: evaluateScores(testSet.samples, testScores[id], testSet.onsetsSML, "ySML", testSet.start, testSet.end, PRIMARY_THRESHOLD),
  };
  testMatched[id] = {
    threshold: thresholds[id],
    AL: evaluateScores(testSet.samples, testScores[id], testSet.onsetsAL, "yAL", testSet.start, testSet.end, thresholds[id]),
    SML: evaluateScores(testSet.samples, testScores[id], testSet.onsetsSML, "ySML", testSet.start, testSet.end, thresholds[id]),
  };
}

// Univariate AUC of the magnetometer features alone (no solar wind).
const univariate = {};
for (const [name, idx] of [["fmi_unrest", 10], ["usgs_unrest", 11], ["mag_unrest", 12]]) {
  univariate[name] = {};
  for (const [label, set] of [["validation", valSet], ["test", testSet]]) {
    const sc = rawFeature(set, idx);
    univariate[name][label] = {
      AL: round(auc(set.samples, sc, "yAL")),
      SML: round(auc(set.samples, sc, "ySML")),
    };
  }
}

const byYear = {};
for (const year of [...VAL_YEARS, ...TEST_YEARS]) {
  const ys = buildSet([year]);
  byYear[year] = { samples: ys.samples.length, variants: {} };
  for (const id of Object.keys(VARIANTS)) {
    const sc = scoreSet(ys, models[id]);
    const thrMatched = thresholds[id];
    byYear[year].variants[id] = {
      at05: {
        AL: evaluateScores(ys.samples, sc, ys.onsetsAL, "yAL", ys.start, ys.end, PRIMARY_THRESHOLD),
        SML: evaluateScores(ys.samples, sc, ys.onsetsSML, "ySML", ys.start, ys.end, PRIMARY_THRESHOLD),
      },
      matched: {
        threshold: thrMatched,
        AL: evaluateScores(ys.samples, sc, ys.onsetsAL, "yAL", ys.start, ys.end, thrMatched),
        SML: evaluateScores(ys.samples, sc, ys.onsetsSML, "ySML", ys.start, ys.end, thrMatched),
      },
    };
  }
}

const summary = {};
for (const [label, group] of [
  ["validationAt05", valAt05],
  ["validationMatched", valMatched],
  ["testAt05", testAt05],
  ["testMatched", testMatched],
]) {
  summary[label] = {};
  for (const id of Object.keys(VARIANTS)) {
    const r = group[id];
    const fmt = (x) =>
      `${x.auc} / ${x.brier} / TPR ${x.tpr} / FPR ${x.fpr} / hit ${x.events.hitRate} (lead15 ${x.events.hitRateLead15Min}) / falseEp ${x.events.falseAlertEpisodesPerDay} / thr ${x.threshold}`;
    summary[label][id] = { AL: fmt(r.AL), SML: fmt(r.SML) };
  }
}
console.log("SUMMARY", JSON.stringify(summary, null, 1));

const out = {
  generatedAt: new Date().toISOString(),
  description:
    "Offline-Vorprüfung: Einfache Magnetometer-Unruhe-Kennzahl aus FMI-IMAGE und USGS-Observatorien (via INTERMAGNET HAPI) zusätzlich zum Solarwind-Basismodell. Training 2010-2013, Validierung 2014-2015, Test 2016-2018. Keine Live-Integration.",
  method: {
    target: "Substurm-Onset in (t, t+60 min]",
    training: "2010-2013, logistische Regression (L2 0,001, Lernrate 0,5, 1500 Epochen), Standardisierung nur aus dem Training",
    validation: "2014-2015: nur zur Wahl der Schwelle für gleiches Alarmvolumen (A bei 0,5)",
    test: "2016-2018: unabhängig, Schwelle aus Validierung unverändert übernommen",
    alOnsets: "Newell & Gjerloev (2011) auf 1-min-AL (OMNI_HRO_1MIN)",
    smlOnsets: "Offizielle Newell-&-Gjerloev-(2011)-Onset-Liste von SuperMAG (list=newell)",
    magnetometer:
      "FMI IMAGE 1-min X (KEV, KIL, IVA, MAS, PEL; CC BY 4.0) und USGS-Observatorien BRW, CMO, DED (1-min X via INTERMAGNET HAPI, best-avail, CC BY-NC 4.0). Der USGS-Webdienst liefert die Historie 2010-2018 über data_host=cwbp2.usgs.gov, ist aber für 9 Jahre sehr langsam; der Standardhost lieferte für 2016-2019 keine Werte. Die USGS-Stationsdaten wurden deshalb über INTERMAGNET geladen. Offline-Forschung, keine Weitergabe der Rohdaten.",
    unrestIndex:
      "Pro Station Spannweite max(X)-min(X) über die letzten 30 Minuten (kausal, Werte bis einschließlich t). fmi_unrest = Mittel über FMI-Stationen mit >=18 gültigen Minuten; usgs_unrest = Mittel über USGS-Stationen mit >=18 gültigen Minuten; mag_unrest = Mittel über alle verfügbaren FMI- und USGS-Stationen (mind. 5 Stationen, mind. 2 FMI und 1 USGS).",
    commonSet:
      "Alle Varianten auf denselben 5-min-Schritten mit vollständigen 10 Solarwind-Merkmalen und allen drei Magnetometer-Kennzahlen ausgewertet.",
    matchedThreshold:
      "Schwelle je Variante so gewählt, dass sie auf der Validierung 2014-2015 gleich viele Alarm-Schritte erzeugt wie A bei 0,5; unverändert auf Test 2016-2018 angewendet.",
    lead15: "Treffer mit mindestens einem Alarm 15-60 min vor dem Onset; Nowcast-Alarme unter 15 min zählen nicht.",
    caveat:
      "Nur 4 Trainingsjahre (2010-2013), weil die historischen USGS-Daten erst ab 2010 vorliegen. Kleine Stichprobe im Vergleich zu Phase 2 (2001-2013). Keine operationelle Warnaussage.",
  },
  split: {
    trainYears: TRAIN_YEARS,
    validationYears: VAL_YEARS,
    testYears: TEST_YEARS,
    epochs: EPOCHS,
    validationTargetAlertSamples: targetValAlerts,
    validationSelectedThresholds: thresholds,
  },
  dataSummary: Object.fromEntries(
    ALL_YEARS.map((y) => {
      const d = yearData[y];
      return [y, {
        omniRows: d.omniRows,
        samples: d.n,
        commonValid: d.valid.reduce((a, v) => a + v, 0),
        baseValid: d.validBase.reduce((a, v) => a + v, 0),
        fmiValid: d.validFmi.reduce((a, v) => a + v, 0),
        usgsValid: d.validUsgs.reduce((a, v) => a + v, 0),
        magValid: d.validMag.reduce((a, v) => a + v, 0),
        magIndexRows: d.magRows,
        onsetsAL: d.alOnsets.length,
        onsetsSML: d.smlOnsets.length,
      }];
    }),
  ),
  featureBlocks: { A: BASE_NAMES, MAG: MAG_NAMES },
  models: Object.fromEntries(
    Object.keys(VARIANTS).map((id) => {
      const m = models[id];
      return [id, {
        features: m.names,
        standardization: {
          mean: Array.from(m.mean).map((x) => +x.toPrecision(6)),
          std: Array.from(m.std).map((x) => +x.toPrecision(6)),
        },
        weights: Array.from(m.w).map((x) => +x.toPrecision(6)),
        bias: +m.b.toPrecision(6),
        trainSamples: m.n,
      }];
    }),
  ),
  univariateAUC: univariate,
  validationAt05: valAt05,
  validationMatched: valMatched,
  testAt05,
  testMatched,
  byYear,
};

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
console.log("wrote", OUT);
