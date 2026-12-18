/**
 * GEM storm reproduction: 3-7 October 2000.
 *
 * Input: public/data/gem-2000-10.json (5-min averages of OMNI 1-min:
 *   BY_GSM, BZ_GSM, flow_speed, Vx, proton_density, T, AL, SYM_H).
 * Driver: rectified v*Bs coupling voltage. Nominal Mays et al. (2009)
 * parameters, lambda_AL = 3275 A/nT (Spencer et al. 2009, this storm).
 */
import gemRaw from "../../public/data/gem-2000-10.json";
import {
  simulateWindmi,
  detectOnsets5Min,
  type SolarWindSample,
} from "./windmi.ts";

interface GemRaw {
  start: number;
  stepMs: number;
  times: number[];
  by: (number | null)[];
  bz: (number | null)[];
  v: (number | null)[];
  vx: (number | null)[];
  n: (number | null)[];
  T: (number | null)[];
  al: (number | null)[];
  symh: (number | null)[];
}

export interface GemMetrics {
  n: number;
  meanObs: number;
  meanModel: number;
  minObs: number;
  minModel: number;
  arv: number;
  cor: number;
  rmse: number;
}

export interface GemResult {
  window: { start: string; end: string; stepMinutes: number };
  driver: string;
  lambdaAL: number;
  params: string;
  metrics: { full: GemMetrics; afterSpinup: GemMetrics };
  published: {
    arvNominalRectified: number;
    arvOptimizedRectified: number;
    note: string;
  };
  onsets: { observed: number; model: number };
  series: {
    times: string[];
    bz: number[];
    v: number[];
    alObs: number[];
    alModel: number[];
    vswKv: number[];
    dstModel: number[];
  };
  observedOnsetTimes: string[];
  modelOnsetTimes: string[];
  computedMs: number;
}

function fill(arr: (number | null)[]): number[] {
  const out = arr.map((x) => (x === null ? NaN : x));
  let last = NaN;
  for (let i = 0; i < out.length; i++) {
    if (Number.isFinite(out[i])) last = out[i];
    else out[i] = last;
  }
  const first = out.find((x) => Number.isFinite(x));
  for (let i = 0; i < out.length; i++) {
    if (!Number.isFinite(out[i])) out[i] = first ?? 0;
  }
  return out;
}

function calcMetrics(model: number[], obs: number[], from = 0): GemMetrics {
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
  const meanObs = sumO / n;
  const meanModel = sumP / n;
  const varO = sumOO / n - meanObs * meanObs;
  const varP = sumPP / n - meanModel * meanModel;
  const cov = sumOP / n - meanObs * meanModel;
  return {
    n,
    meanObs: +meanObs.toFixed(1),
    meanModel: +meanModel.toFixed(1),
    minObs: +minObs.toFixed(1),
    minModel: +minModel.toFixed(1),
    arv: +(sumErr2 / (n * varO)).toFixed(3),
    cor: +(cov / Math.sqrt(varO * varP)).toFixed(3),
    rmse: +Math.sqrt(sumErr2 / n).toFixed(1),
  };
}

let cached: GemResult | null = null;

export function getGemReproduction(): GemResult {
  if (cached) return cached;
  const tStart = performance.now();
  const raw = gemRaw as unknown as GemRaw;
  const by = fill(raw.by);
  const bz = fill(raw.bz);
  const v = fill(raw.v);
  const alObs = raw.al.map((x) => (x === null ? NaN : x));

  const samples: SolarWindSample[] = raw.times.map((t, i) => ({
    t,
    by: by[i],
    bz: bz[i],
    v: v[i],
  }));

  const sim = simulateWindmi(samples, { dtSeconds: 5, lambdaAL: 3275 });
  const n = sim.times.length;
  const full = calcMetrics(sim.alModel, alObs, 0);
  const afterSpinup = calcMetrics(sim.alModel, alObs, Math.min(144, n - 1)); // skip 12 h
  const onsetsModel = detectOnsets5Min(sim.alModel, sim.times);
  const onsetsObs = detectOnsets5Min(alObs, sim.times);

  cached = {
    window: {
      start: new Date(raw.times[0]).toISOString(),
      end: new Date(raw.times[n - 1]).toISOString(),
      stepMinutes: raw.stepMs / 60000,
    },
    driver: "Gleichgerichtete Kopplung v·Bs mit L_eff = 10 R_E (Reiff & Luhmann 1986; Mays et al. 2009)",
    lambdaAL: 3275,
    params: "Nominelle WINDMI-Parameter, Mays et al. (2009), Table 1",
    metrics: { full, afterSpinup },
    published: {
      arvNominalRectified: 0.78,
      arvOptimizedRectified: 0.58,
      note: "Horton et al. (2005, GRL) für den GEM-Sturm 3.–7. Okt. 2000: ARV 0.78 mit physikalischen Nominellwerten und 0.58 mit genetisch optimierten Parametern (gleichgerichtete Kopplung).",
    },
    onsets: { observed: onsetsObs.length, model: onsetsModel.length },
    series: {
      times: raw.times.map((t) => new Date(t).toISOString()),
      bz: bz.map((x) => +x.toFixed(2)),
      v: v.map((x) => +x.toFixed(1)),
      alObs: alObs.map((x) => (Number.isFinite(x) ? +x.toFixed(1) : NaN)),
      alModel: sim.alModel.map((x) => +x.toFixed(1)),
      vswKv: sim.vsw.map((x) => +(x / 1000).toFixed(2)),
      dstModel: sim.dstModel.map((x) => +x.toFixed(1)),
    },
    observedOnsetTimes: onsetsObs.map((o) => new Date(o.time).toISOString()),
    modelOnsetTimes: onsetsModel.map((o) => new Date(o.time).toISOString()),
    computedMs: +(performance.now() - tStart).toFixed(1),
  };
  return cached;
}
