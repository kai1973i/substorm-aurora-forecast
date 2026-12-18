/**
 * Phase 2: multi-year training and temporal split.
 *
 * Train:      2001-2013 (13 years)
 * Validation: 2014-2015 (threshold selection only)
 * Test:       2016-2018 (out of sample, 3 years)
 *
 * Variants A-D use the same features as Phase 1. Features are held in flat typed
 * arrays to keep memory low for 18 years of 5-min samples. Thresholds for equal
 * alert volume are selected on validation and then applied unchanged to test.
 *
 * Run:
 *   node --experimental-strip-types scripts/compare-supermag-phase2.mts /tmp/omni
 * Writes public/data/validation-supermag-phase2.json and local models in DIR.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname } from "node:path";
import { simulateWindmi } from "../src/lib/windmi.ts";

const DIR = process.argv[2] ?? "/tmp/omni";
const OUT = "public/data/validation-supermag-phase2.json";
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const TRAIN_YEARS = range(2001, 2013);
const VAL_YEARS = [2014, 2015];
const TEST_YEARS = [2016, 2017, 2018];
const ALL_YEARS = [...TRAIN_YEARS, ...VAL_YEARS, ...TEST_YEARS];
const HORIZON_MS = 60 * 60 * 1000;
const PRIMARY_THRESHOLD = 0.5;
const WARMUP_MS = 12 * 3600 * 1000;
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
const DIM = ALL_NAMES.length;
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
  return {
    rows,
    al1: al1mRows.map((r) => clean(r.vals[0], 99999, 9999)),
    t1: al1mRows.map((r) => r.t),
  };
}

function loadSupermagYear(year) {
  const path = `${DIR}/supermag_5min_${year}.csv`;
  if (!existsSync(path)) throw new Error(`Fehlt: ${path}`);
  const lines = readFileSync(path, "utf8").trim().split(/\r?\n/);
  const header = lines[0].split(",");
  const idx = Object.fromEntries(header.map((h, i) => [h, i]));
  const map = new Map();
  for (let k = 1; k < lines.length; k++) {
    const p = lines[k].split(",");
    const t = Number(p[idx.t_ms]);
    const num = (name) => (p[idx[name]] === "" ? NaN : Number(p[idx[name]]));
    map.set(t, {
      sml: num("sml"),
      smu: num("smu"),
      sme: num("sme"),
      sml_night: num("sml_night"),
      sml_dusk: num("sml_dusk"),
      sml_dawn: num("sml_dawn"),
      sml_day: num("sml_day"),
    });
  }
  return map;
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

function buildWindmiAlYear(rows, prevTail) {
  const inputRows = [...prevTail, ...rows];
  const a = buildBaseArrays(inputRows);
  const input = inputRows.map((r, i) => ({
    t: r.t,
    by: Number.isFinite(a.by[i]) ? a.by[i] : 0,
    bz: Number.isFinite(a.bz[i]) ? a.bz[i] : 0,
    v: Number.isFinite(a.v[i]) ? a.v[i] : 400,
  }));
  const sim = simulateWindmi(input, { dtSeconds: 5, lambdaAL: 3275 });
  const map = new Map();
  const firstCurrent = rows[0].t;
  const lastCurrent = rows[rows.length - 1].t;
  const isFirstYear = prevTail.length === 0;
  for (let i = 0; i < sim.times.length; i++) {
    const t = sim.times[i];
    if (t < firstCurrent || t > lastCurrent) continue;
    const ok = !isFirstYear || t - firstCurrent >= WARMUP_MS;
    map.set(t, ok ? sim.alModel[i] : NaN);
  }
  return map;
}

function buildSamplesFlat(rows, smMap, alMap, alOnsets, smlOnsets) {
  const a = buildBaseArrays(rows);
  const sml = rows.map((r) => smMap.get(r.t)?.sml ?? NaN);
  const smu = rows.map((r) => smMap.get(r.t)?.smu ?? NaN);
  const sme = rows.map((r) => smMap.get(r.t)?.sme ?? NaN);
  const night = rows.map((r) => smMap.get(r.t)?.sml_night ?? NaN);
  const dusk = rows.map((r) => smMap.get(r.t)?.sml_dusk ?? NaN);
  const dawn = rows.map((r) => smMap.get(r.t)?.sml_dawn ?? NaN);
  const day = rows.map((r) => smMap.get(r.t)?.sml_day ?? NaN);
  const al = rows.map((r) => alMap.get(r.t) ?? NaN);

  const start = Date.UTC(new Date(rows[0].t).getUTCFullYear(), 0, 1);
  const end = Date.UTC(new Date(rows[0].t).getUTCFullYear() + 1, 0, 1);
  const meta = [];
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
    const cn = [cn0, mean(dusk, i - 11, i + 1), mean(dawn, i - 11, i + 1), cd0, cn0 - cd0];
    const wn = [al[i], sml[i] - al[i]];
    meta.push({ t, features: [...base, ...bn, ...cn, ...wn] });
  }
  const n = meta.length;
  const features = new Float32Array(n * DIM);
  const times = new Float64Array(n);
  const valid = new Uint8Array(n);
  const yAL = new Uint8Array(n);
  const ySML = new Uint8Array(n);
  let jAL = 0;
  let jSML = 0;
  for (let i = 0; i < n; i++) {
    const s = meta[i];
    times[i] = s.t;
    while (jAL < alOnsets.length && alOnsets[jAL] <= s.t) jAL++;
    while (jSML < smlOnsets.length && smlOnsets[jSML] <= s.t) jSML++;
    yAL[i] = jAL < alOnsets.length && alOnsets[jAL] <= s.t + HORIZON_MS ? 1 : 0;
    ySML[i] = jSML < smlOnsets.length && smlOnsets[jSML] <= s.t + HORIZON_MS ? 1 : 0;
    let vd = 0;
    let prefixOk = true;
    for (let k = 0; k < DIM; k++) {
      const v = s.features[k];
      if (Number.isFinite(v)) {
        features[i * DIM + k] = v;
        if (prefixOk) vd = k + 1;
      } else {
        features[i * DIM + k] = NaN;
        prefixOk = false;
      }
    }
    valid[i] = vd;
  }
  return { n, features, times, valid, yAL, ySML, alOnsets, smlOnsets, start, end };
}

// ----- Data loading -----
if (!existsSync(`${DIR}/supermag_5min_${ALL_YEARS[ALL_YEARS.length - 1]}.csv`)) {
  throw new Error(`SuperMAG-Dateien fehlen in ${DIR}. Zuerst scripts/fetch-supermag.mjs ${DIR} 2001-2018`);
}
const yearData = {};
let prevTail = [];
for (const year of ALL_YEARS) {
  const { rows, al1, t1 } = loadOmniYear(year);
  const smMap = loadSupermagYear(year);
  const alOnsets = findOnsets(t1, al1);
  const smlOnsets = parseSmlOnsets(year);
  const alMap = buildWindmiAlYear(rows, prevTail);
  const d = buildSamplesFlat(rows, smMap, alMap, alOnsets, smlOnsets);
  d.omniRows = rows.length;
  d.smRows = smMap.size;
  yearData[year] = d;
  console.log(
    year,
    "samples", d.n,
    "validA", d.valid.reduce((a, v) => a + (v >= 10), 0),
    "validB", d.valid.reduce((a, v) => a + (v >= 17), 0),
    "validC", d.valid.reduce((a, v) => a + (v >= 22), 0),
    "validD", d.valid.reduce((a, v) => a + (v >= 24), 0),
    "AL", alOnsets.length,
    "SML", smlOnsets.length,
  );
  prevTail = rows.filter((r) => r.t >= Date.UTC(year + 1, 0, 1) - 2 * 86400000);
}

// ----- Training on flat matrices -----
function makeTrainSet(years, dim, key) {
  let n = 0;
  for (const y of years) {
    const d = yearData[y];
    for (let i = 0; i < d.n; i++) if (d.valid[i] >= dim) n++;
  }
  const meanV = new Float64Array(dim);
  for (const y of years) {
    const d = yearData[y];
    for (let i = 0; i < d.n; i++) {
      if (d.valid[i] < dim) continue;
      const off = i * DIM;
      for (let k = 0; k < dim; k++) meanV[k] += d.features[off + k];
    }
  }
  for (let k = 0; k < dim; k++) meanV[k] /= n;
  const stdV = new Float64Array(dim);
  for (const y of years) {
    const d = yearData[y];
    for (let i = 0; i < d.n; i++) {
      if (d.valid[i] < dim) continue;
      const off = i * DIM;
      for (let k = 0; k < dim; k++) {
        const x = d.features[off + k] - meanV[k];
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
      if (d.valid[i] < dim) continue;
      const off = i * DIM;
      const dst = pos * dim;
      for (let k = 0; k < dim; k++) X[dst + k] = (d.features[off + k] - meanV[k]) / stdV[k];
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
for (const [id, dim] of Object.entries(VARIANT_DIM)) {
  console.log("training", id, "...");
  const started = Date.now();
  const train = makeTrainSet(TRAIN_YEARS, dim, "yAL");
  const { w, b } = trainLogistic(train.X, train.Y, train.n, dim);
  models[id] = { id, dim, names: ALL_NAMES.slice(0, dim), w, b, mean: train.mean, std: train.std, n: train.n };
  console.log(
    "trained", id, "n", train.n, "bias", +b.toFixed(4),
    "in", ((Date.now() - started) / 1000).toFixed(1), "s",
    "top", Object.fromEntries(ALL_NAMES.slice(0, dim).map((nm, i) => [nm, +w[i].toFixed(3)]).sort((a, c) => Math.abs(c[1]) - Math.abs(a[1])).slice(0, 4)),
  );
  // free the large training matrix before the next variant
  train.X = null;
  train.Y = null;
}

// ----- Evaluation sets (common: all 24 features finite) -----
function buildSet(years) {
  const samples = [];
  const refs = [];
  for (const y of years) {
    const d = yearData[y];
    for (let i = 0; i < d.n; i++) {
      if (d.valid[i] < 24) continue;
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

function buildFullSet(years) {
  const samples = [];
  const refs = [];
  for (const y of years) {
    const d = yearData[y];
    for (let i = 0; i < d.n; i++) {
      if (d.valid[i] < 10) continue;
      samples.push({ t: d.times[i], yAL: d.yAL[i], ySML: d.ySML[i] });
      refs.push([y, i]);
    }
  }
  return { samples, refs };
}

function scoreSet(set, model) {
  const dim = model.dim;
  const out = new Float64Array(set.samples.length);
  for (let k = 0; k < set.samples.length; k++) {
    const [y, i] = set.refs[k];
    const d = yearData[y];
    const off = i * DIM;
    let z = model.b;
    for (let j = 0; j < dim; j++) z += model.w[j] * ((d.features[off + j] - model.mean[j]) / model.std[j]);
    out[k] = 1 / (1 + Math.exp(-z));
  }
  return out;
}

// ----- Metrics (same definitions as Phase 1) -----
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
for (const id of Object.keys(VARIANT_DIM)) {
  valScores[id] = scoreSet(valSet, models[id]);
  testScores[id] = scoreSet(testSet, models[id]);
}

// Select thresholds on validation to match A's alert volume at 0.5.
const targetValAlerts = valScores.A.filter((p) => p >= PRIMARY_THRESHOLD).length;
const thresholds = {};
const valMatched = {};
for (const id of Object.keys(VARIANT_DIM)) {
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
for (const id of Object.keys(VARIANT_DIM)) {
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

// Baseline A on all baseline-valid test samples (reference, not common set).
const fullSet = buildFullSet(TEST_YEARS);
const fullScoresA = scoreSet(fullSet, models.A);
const baselineFull = {
  samples: fullSet.samples.length,
  AL: evaluateScores(fullSet.samples, fullScoresA, testSet.onsetsAL, "yAL", testSet.start, testSet.end, PRIMARY_THRESHOLD),
  SML: evaluateScores(fullSet.samples, fullScoresA, testSet.onsetsSML, "ySML", testSet.start, testSet.end, PRIMARY_THRESHOLD),
};

// Individual years (validation and test) on common samples.
const byYear = {};
for (const year of [...VAL_YEARS, ...TEST_YEARS]) {
  const ys = buildSet([year]);
  byYear[year] = { samples: ys.samples.length, variants: {} };
  for (const id of Object.keys(VARIANT_DIM)) {
    const sc = scoreSet(ys, models[id]);
    const isTest = TEST_YEARS.includes(year);
    const thrMatched = isTest ? thresholds[id] : thresholds[id]; // validation-selected for both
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
  ["baselineFull", { A: baselineFull }],
  ["validationAt05", valAt05],
  ["validationMatched", valMatched],
  ["testAt05", testAt05],
  ["testMatched", testMatched],
]) {
  summary[label] = {};
  for (const id of ["A", "B", "C", "D"]) {
    const r = group[id];
    if (!r) continue;
    const fmt = (x) => `${x.auc} / ${x.brier} / hit ${x.events.hitRate} (lead15 ${x.events.hitRateLead15Min}) / falseEp ${x.events.falseAlertEpisodesPerDay} / thr ${x.threshold}`;
    summary[label][id] = { AL: fmt(r.AL), SML: fmt(r.SML) };
  }
}
console.log("SUMMARY", JSON.stringify(summary, null, 1));

const localModels = Object.fromEntries(
  Object.keys(VARIANT_DIM).map((id) => {
    const m = models[id];
    return [id, {
      features: m.names,
      standardization: { mean: Array.from(m.mean).map((x) => +x.toPrecision(6)), std: Array.from(m.std).map((x) => +x.toPrecision(6)) },
      weights: Array.from(m.w).map((x) => +x.toPrecision(6)),
      bias: +m.b.toPrecision(6),
      trainSamples: m.n,
    }];
  }),
);
writeFileSync(`${DIR}/supermag-phase2-models.json`, JSON.stringify(localModels, null, 2) + "\n");

const out = {
  generatedAt: new Date().toISOString(),
  description:
    "Phase 2: Mehrjähriges Training 2001-2013, Validierung 2014-2015 (nur Schwellenwahl), Test 2016-2018 (out of sample). Varianten A-D wie in Phase 1.",
  method: {
    target: "Substurm-Onset in (t, t+60 min]",
    training: "2001-2013, logistische Regression (L2 0,001, Lernrate 0,5, 1500 Epochen), Standardisierung nur aus dem Training",
    validation: "2014-2015: nur zur Wahl der Schwelle für gleiches Alarmvolumen (A bei 0,5)",
    test: "2016-2018: unabhängig, Schwelle aus Validierung unverändert übernommen",
    alOnsets: "Newell & Gjerloev (2011) auf 1-min-AL (OMNI_HRO_1MIN)",
    smlOnsets: "Offizielle Newell-&-Gjerloev-(2011)-Onset-Liste von SuperMAG (list=newell)",
    supermagData:
      "1-min SML, SMU, SME, SMLr/SMLrmlt (24 MLT-Sektoren) und SMUr; kausal zu 5-min-Werten (T-5 min, T] aggregiert.",
    supermagTerms: "SuperMAG-Daten und trainierte Gewichte nur lokal, nicht im Repository (Rules of the Road).",
    windmi:
      "WINDMI nominell wie Live-App, je Jahr mit 2 Tagen Vorgeschichte aus dem Vorjahr als Aufwärmphase; 2001 erste 12 h Aufwärmphase.",
    commonSet:
      "Alle Varianten auf denselben 5-min-Schritten mit vollständigen 24 Merkmalen ausgewertet.",
    matchedThreshold:
      "Schwelle je Variante so gewählt, dass sie auf dem Validierungsjahr 2014-2015 gleich viele Alarm-Schritte erzeugt wie A bei 0,5; unverändert auf Test 2016-2018 angewendet.",
    lead15: "Treffer mit mindestens einem Alarm 15-60 min vor dem Onset; Nowcast-Alarme unter 15 min zählen nicht.",
    caveat: "SML ist Merkmal und Grundlage der SML-Onset-Liste; AL-Ergebnisse und Lead15 sind aussagekräftiger.",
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
        supermag5minRows: d.smRows,
        samples: d.n,
        completeA: d.valid.reduce((a, v) => a + (v >= 10), 0),
        completeB: d.valid.reduce((a, v) => a + (v >= 17), 0),
        completeC: d.valid.reduce((a, v) => a + (v >= 22), 0),
        completeD: d.valid.reduce((a, v) => a + (v >= 24), 0),
        onsetsAL: d.alOnsets.length,
        onsetsSML: d.smlOnsets.length,
      }];
    }),
  ),
  featureBlocks: { A: BASE_NAMES, B: B_NAMES, C: C_NAMES, D: D_NAMES },
  baselineFull,
  validationAt05: valAt05,
  validationMatched: valMatched,
  testAt05,
  testMatched,
  byYear,
};

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
console.log("wrote", OUT);
console.log("wrote local models", `${DIR}/supermag-phase2-models.json`);
