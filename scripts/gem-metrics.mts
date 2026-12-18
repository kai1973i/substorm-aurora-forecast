/**
 * Reproduce the 3-7 October 2000 GEM storm with WINDMI and report
 * metrics against the OMNI 1-min AL index (5-min averages in the data file).
 *
 * Run: node --experimental-strip-types scripts/gem-metrics.mts
 * (Node >= 23 runs TypeScript directly.)
 */
import { readFileSync } from "node:fs";
import {
  simulateWindmi,
  detectOnsets5Min,
  type SolarWindSample,
} from "../src/lib/windmi.ts";

interface GemData {
  times: number[];
  by: (number | null)[];
  bz: (number | null)[];
  v: (number | null)[];
  al: (number | null)[];
}

const data: GemData = JSON.parse(
  readFileSync("public/data/gem-2000-10.json", "utf8"),
);

// Fill short data gaps linearly; drop leading/trailing invalid samples.
const fill = (arr: (number | null)[]): number[] => {
  const out = arr.map((x) => (x === null ? NaN : x));
  let last = NaN;
  for (let i = 0; i < out.length; i++) {
    if (Number.isFinite(out[i])) last = out[i];
    else out[i] = last;
  }
  // back-fill leading gaps
  const firstValid = out.find((x) => Number.isFinite(x));
  for (let i = 0; i < out.length; i++) {
    if (!Number.isFinite(out[i])) out[i] = firstValid ?? 0;
  }
  return out;
};

const by = fill(data.by);
const bz = fill(data.bz);
const v = fill(data.v);
const alObs = data.al.map((x) => (x === null ? NaN : x));

const samples: SolarWindSample[] = data.times.map((t, i) => ({
  t,
  by: by[i],
  bz: bz[i],
  v: v[i],
}));

const t0 = performance.now();
const sim = simulateWindmi(samples, { lambdaAL: 3275, dtSeconds: 5 });
const elapsed = performance.now() - t0;

// Metrics versus observed AL (same 5-min grid). Compare both full window
// and after a 12 h spin-up.
function metrics(model: number[], obs: number[], from = 0, to = model.length) {
  let n = 0, sumO = 0, sumP = 0, sumOO = 0, sumPP = 0, sumOP = 0, sumErr2 = 0;
  for (let i = from; i < to; i++) {
    if (!Number.isFinite(obs[i]) || !Number.isFinite(model[i])) continue;
    n++;
    sumO += obs[i];
    sumP += model[i];
    sumOO += obs[i] * obs[i];
    sumPP += model[i] * model[i];
    sumOP += obs[i] * model[i];
    sumErr2 += (model[i] - obs[i]) ** 2;
  }
  const meanO = sumO / n;
  const meanP = sumP / n;
  const varO = sumOO / n - meanO * meanO;
  const varP = sumPP / n - meanP * meanP;
  const cov = sumOP / n - meanO * meanP;
  const arv = sumErr2 / (n * varO);
  const cor = cov / Math.sqrt(varO * varP);
  const rmse = Math.sqrt(sumErr2 / n);
  return { n, meanObs: meanO, meanModel: meanP, minObs: Math.min(...obs.slice(from, to).filter(Number.isFinite)), minModel: Math.min(...model.slice(from, to)), arv, cor, rmse };
}

const n = sim.times.length;
const full = metrics(sim.alModel, alObs, 0, n);
const spin = metrics(sim.alModel, alObs, 144, n); // skip 12 h
const onsetsModel = detectOnsets5Min(sim.alModel, sim.times);
const onsetsObs = detectOnsets5Min(alObs, sim.times);

console.log("elapsed ms:", elapsed.toFixed(1));
console.log("AL model range:", Math.min(...sim.alModel).toFixed(1), "to", Math.max(...sim.alModel).toFixed(1), "nT");
console.log("AL obs   range:", Math.min(...alObs.filter(Number.isFinite)).toFixed(1), "to", Math.max(...alObs.filter(Number.isFinite)).toFixed(1), "nT");
console.log("Dst model range:", Math.min(...sim.dstModel).toFixed(1), "to", Math.max(...sim.dstModel).toFixed(1), "nT");
console.log("FULL     ", JSON.stringify(full));
console.log("SKIP 12H ", JSON.stringify(spin));
console.log("onsets model:", onsetsModel.length, "obs:", onsetsObs.length);
console.log("states end:", sim.states[n - 1].map((x) => +x.toPrecision(4)));
