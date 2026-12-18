/**
 * WINDMI: low-dimensional physics model of the coupled
 * magnetosphere-ionosphere system.
 *
 * Equations: Horton & Doxas (1996); Spencer et al. (2007);
 * Horton et al. (2018), Earth, Planets and Space 70:118, Eqs. (1)-(8).
 * Nominal parameters: Mays et al. (2009), Space Weather 7, S07001, Table 1.
 * AL scale for the Oct 2000 GEM storm: Spencer et al. (2009), lambda_AL = 3275 A/nT.
 *
 * State vector: X = [I, V, p, K_par, I1, V_I, I2, W_rc]
 *   I     geotail (lobe) current            [A]
 *   V     cross-tail voltage               [V]
 *   p     central plasma sheet pressure    [Pa]
 *   K_par parallel flow kinetic energy     [J]
 *   I1    nightside region-1 current       [A]
 *   V_I   region-1 loop voltage            [V]
 *   I2    region-2 / partial ring current  [A]
 *   W_rc  ring current energy              [J]
 *
 * Time in seconds. SI units throughout.
 */

export interface WindmiParams {
  L: number;
  M: number;
  C: number;
  sigma: number;
  omegaCps: number;
  u0: number;
  Ic: number;
  alpha: number;
  tauPar: number;
  tauE: number;
  L1: number;
  C1: number;
  sigmaI: number;
  Rprc: number;
  tauRc: number;
  L2: number;
  RA2: number;
  Btr: number;
  Aeff: number;
  Ly: number;
  dI: number;
}

/** Nominal WINDMI parameters from Mays et al. (2009), Table 1. */
export const NOMINAL_PARAMS: WindmiParams = {
  L: 90,
  M: 1,
  C: 5.0e4,
  sigma: 8,
  omegaCps: 2.6e24,
  u0: 4.0e-9,
  Ic: 1.78e7,
  alpha: 8.0e11,
  tauPar: 600,
  tauE: 1800,
  L1: 20,
  C1: 800,
  sigmaI: 3,
  Rprc: 0.1,
  tauRc: 12 * 3600,
  L2: 8,
  RA2: 0.3,
  Btr: 5.0e-9,
  Aeff: 8.14e13,
  Ly: 3.2e7,
  dI: 1.25e5,
};

export const RE = 6.371e6; // m
/** Effective cross-tail width of the rectified coupling (Reiff & Luhmann 1986; Mays 2009): 10 R_E. */
export const LY_EFF_RECTIFIED = 10 * RE;
/** Baseline viscous voltage used when the IMF has no southward component. */
export const VISCOUS_VOLTAGE = 4.0e3;

export interface SolarWindSample {
  /** Unix time in ms (UTC). */
  t: number;
  by: number; // nT, GSM
  bz: number; // nT, GSM
  /** Bulk speed magnitude in km/s. */
  v: number;
  vx?: number; // km/s, GSM (optional)
  n?: number; // proton density cm^-3
}

/** Rectified v*Bs coupling voltage. */
export function rectifiedVoltage(sample: Pick<SolarWindSample, "bz" | "v">): number {
  const bs = Math.max(0, -sample.bz) * 1e-9; // T
  const v = Math.abs(sample.v) * 1e3; // m/s
  return Math.max(VISCOUS_VOLTAGE, v * bs * LY_EFF_RECTIFIED);
}

/**
 * Newell et al. (2007, 2008) dayside reconnection rate
 * dPhi_MP/dt = v^(4/3) * B_T^(2/3) * sin^(8/3)(theta/2)
 * with v in km/s and B in nT. Uses B_T = sqrt(By^2 + Bz^2).
 */
export function newellCoupling(sample: Pick<SolarWindSample, "by" | "bz" | "v">): number {
  const v = Math.max(Math.abs(sample.v), 1);
  const bt = Math.hypot(sample.by, sample.bz);
  if (bt <= 0) return 0;
  const theta = Math.atan2(sample.by, sample.bz); // 0 = northward, pi = southward
  const s = Math.max(0, Math.sin(theta / 2));
  return Math.pow(v, 4 / 3) * Math.pow(bt, 2 / 3) * Math.pow(s, 8 / 3);
}

function derivative(state: Float64Array, vsw: number, P: WindmiParams, out: Float64Array): void {
  const I = state[0];
  const V = state[1];
  const p = Math.max(state[2], 0);
  const K = Math.max(state[3], 0);
  const I1 = state[4];
  const VI = state[5];
  const I2 = state[6];
  const Wrc = state[7];

  const Ips = P.alpha * Math.sqrt(p);
  const u = (I - P.Ic) / P.dI;
  const theta = 0.5 * (1 + Math.tanh(u));
  const qPar = P.u0 * p * Math.sqrt(K) * theta;

  // Coupled lobe / region-1 inductances: L dI/dt - M dI1/dt = Vsw - V
  //                                     L1 dI1/dt - M dI/dt = V - VI
  const a = vsw - V;
  const b = V - VI;
  const det = P.L * P.L1 - P.M * P.M;
  const dI = (a * P.L1 + P.M * b) / det;
  const dI1 = (P.L * b + P.M * a) / det;

  out[0] = dI;
  out[1] = (I - I1 - Ips - P.sigma * V) / P.C;
  out[2] =
    (2 / 3) *
    (P.sigma * V * V / P.omegaCps -
      qPar -
      (p * V * P.Aeff) / (P.omegaCps * P.Btr * P.Ly) -
      (1.5 * p) / P.tauE);
  out[3] = Ips * V - K / P.tauPar;
  out[4] = dI1;
  out[5] = (I1 - I2 - P.sigmaI * VI) / P.C1;
  out[6] = (VI - (P.Rprc + P.RA2) * I2) / P.L2;
  out[7] =
    P.Rprc * I2 * I2 +
    (p * V * P.Aeff) / (P.Btr * P.Ly) -
    Wrc / P.tauRc;
}

/**
 * Run WINDMI with a piecewise-linear solar wind input.
 * Returns output sampled at every input time (plus optional extra outputs).
 */
export interface WindmiOutput {
  times: number[];
  alModel: number[]; // nT, -I1 / lambda
  dstModel: number[]; // nT, Dessler-Parker-Sckopke from W_rc
  i1: number[]; // A
  states: number[][];
  vsw: number[]; // V
}

export interface WindmiOptions {
  params?: Partial<WindmiParams>;
  /** RK4 internal step in seconds. Must resolve the L2/R2 mode (~20 s). Default 5 s. */
  dtSeconds?: number;
  /** A per nT. Spencer et al. (2009): 3275 for the Oct 2000 storm. */
  lambdaAL?: number;
  initialState?: number[];
}

/** Ring current energy [J] to Dst [nT] via the Dessler-Parker-Sckopke relation. */
export function wrcToDst(Wrc: number): number {
  const B0 = 3.11e-5; // T, mean equatorial field
  const RE_ = 6.371e6;
  const mu0 = 4 * Math.PI * 1e-7;
  // - (2/3) * B0[nT] * mu0*W / (B0[T]^2 * R_E^3)
  return -((2 / 3) * (B0 * 1e9) * mu0 * Wrc) / (B0 * B0 * RE_ ** 3);
}

export function simulateWindmi(
  input: SolarWindSample[],
  options: WindmiOptions = {},
): WindmiOutput {
  const P: WindmiParams = { ...NOMINAL_PARAMS, ...(options.params ?? {}) };
  const dt = options.dtSeconds ?? 5;
  const lambdaAL = options.lambdaAL ?? 3275;
  if (input.length === 0) {
    return { times: [], alModel: [], dstModel: [], i1: [], states: [], vsw: [] };
  }

  const state = new Float64Array(
    options.initialState ?? [0, 0, 1e-10, 0, 0, 0, 0, 0],
  );
  const k1 = new Float64Array(8);
  const k2 = new Float64Array(8);
  const k3 = new Float64Array(8);
  const k4 = new Float64Array(8);
  const tmp = new Float64Array(8);
  const out: WindmiOutput = {
    times: [],
    alModel: [],
    dstModel: [],
    i1: [],
    states: [],
    vsw: [],
  };

  const record = (tMs: number, vsw: number) => {
    out.times.push(tMs);
    out.alModel.push(-state[4] / lambdaAL);
    out.dstModel.push(wrcToDst(state[7]));
    out.i1.push(state[4]);
    out.states.push(Array.from(state));
    out.vsw.push(vsw);
  };

  const vswAt = (idx: number, frac: number): number => {
    const a = input[idx];
    const b = input[Math.min(idx + 1, input.length - 1)];
    const vsA = rectifiedVoltage(a);
    const vsB = rectifiedVoltage(b);
    return vsA + (vsB - vsA) * frac;
  };

  record(input[0].t, rectifiedVoltage(input[0]));

  for (let i = 0; i < input.length - 1; i++) {
    const t0 = input[i].t;
    const t1 = input[i + 1].t;
    const spanSec = (t1 - t0) / 1000;
    if (spanSec <= 0) continue;
    const steps = Math.max(1, Math.ceil(spanSec / dt));
    const h = spanSec / steps;

    for (let s = 0; s < steps; s++) {
      const frac0 = s / steps;
      const fracMid = (s + 0.5) / steps;
      const frac1 = (s + 1) / steps;
      const v0 = vswAt(i, frac0);
      const vMid = vswAt(i, fracMid);
      const v1 = vswAt(i, frac1);

      derivative(state, v0, P, k1);
      for (let j = 0; j < 8; j++) tmp[j] = state[j] + 0.5 * h * k1[j];
      derivative(tmp, vMid, P, k2);
      for (let j = 0; j < 8; j++) tmp[j] = state[j] + 0.5 * h * k2[j];
      derivative(tmp, vMid, P, k3);
      for (let j = 0; j < 8; j++) tmp[j] = state[j] + h * k3[j];
      derivative(tmp, v1, P, k4);
      for (let j = 0; j < 8; j++) {
        state[j] += (h / 6) * (k1[j] + 2 * k2[j] + 2 * k3[j] + k4[j]);
      }
      if (!(state[2] >= 0)) state[2] = 0; // guard tiny negative pressure
      if (!(state[3] >= 0)) state[3] = 0;
    }
    record(t1, rectifiedVoltage(input[i + 1]));
  }

  return out;
}

/**
 * Deterministic substorm onset detection on an AL time series.
 * Uses the Newell & Gjerloev (2011) criteria as published for 1-min SML,
 * applied to a 1-min series:
 *   AL(t0+1)-AL(t0) < -15 nT, +2 < -30 nT, +3 < -45 nT,
 *   mean(AL(t0+4..t0+29)) - AL(t0) < -100 nT.
 * Onset is placed at t0.
 */
export function detectOnsets(
  al: number[],
  timesMs: number[],
  stepSeconds = 60,
): { time: number; alAtOnset: number }[] {
  const onsets: { time: number; alAtOnset: number }[] = [];
  const minGapMs = 30 * 60 * 1000;
  for (let i = 4; i + 30 < al.length; i++) {
    const a0 = al[i];
    if (!Number.isFinite(a0)) continue;
    if (al[i + 1] - a0 < -15 && al[i + 2] - a0 < -30 && al[i + 3] - a0 < -45) {
      let sum = 0;
      let count = 0;
      for (let j = i + 4; j <= i + 29; j++) {
        sum += al[j];
        count++;
      }
      if (sum / count - a0 < -100) {
        const t = timesMs[i];
        const last = onsets[onsets.length - 1];
        if (!last || t - last.time >= minGapMs) {
          onsets.push({ time: t, alAtOnset: a0 });
        }
      }
    }
  }
  return onsets;
}

/** Resample a 1-min or irregular series to regular step by simple averaging in bins. */
export function resampleSeries<T extends { t: number }>(
  data: T[],
  stepMs: number,
  fields: (keyof T)[],
): Record<string, number>[] {
  const out: Record<string, number>[] = [];
  if (data.length === 0) return [];
  const start = Math.ceil(data[0].t / stepMs) * stepMs;
  let idx = 0;
  for (let t = start; t <= data[data.length - 1].t; t += stepMs) {
    const acc: Record<string, number> = { t };
    const cnt: Record<string, number> = {};
    while (idx < data.length && data[idx].t < t + stepMs / 2) {
      if (data[idx].t >= t - stepMs / 2) {
        for (const f of fields) {
          const val = data[idx][f] as unknown as number;
          if (Number.isFinite(val)) {
            acc[f as string] = (acc[f as string] ?? 0) + val;
            cnt[f as string] = (cnt[f as string] ?? 0) + 1;
          }
        }
      }
      idx++;
    }
    for (const f of fields) {
      const key = f as string;
      if (cnt[key]) out.push({ ...acc, [key]: acc[key] / cnt[key] });
    }
    if (out.length === 0 || out[out.length - 1].t !== t) {
      out.push({ t, ...Object.fromEntries(fields.map((f) => [f, NaN])) });
    }
  }
  return out;
}

/**
 * Deterministic onset rule for 5-minute AL series (used for the model output
 * and for the 5-min OMNI AL data in the GEM reproduction):
 *   AL drops by at least 100 nT within 10 minutes and the next 30 minutes
 *   stay at least 100 nT below the starting value.
 * Onsets closer than 30 minutes are merged.
 */
export function detectOnsets5Min(
  al: number[],
  timesMs: number[],
): { time: number; alAtOnset: number }[] {
  const onsets: { time: number; alAtOnset: number }[] = [];
  const minGapMs = 30 * 60 * 1000;
  for (let i = 0; i + 8 < al.length; i++) {
    const a0 = al[i];
    if (!Number.isFinite(a0)) continue;
    if (!Number.isFinite(al[i + 2])) continue;
    if (al[i + 2] - a0 <= -100) {
      let sum = 0;
      let cnt = 0;
      for (let j = i + 1; j <= i + 6; j++) {
        sum += al[j];
        cnt++;
      }
      if (sum / cnt - a0 <= -100) {
        const t = timesMs[i];
        const last = onsets[onsets.length - 1];
        if (!last || t - last.time >= minGapMs) {
          onsets.push({ time: t, alAtOnset: a0 });
        }
      }
    }
  }
  return onsets;
}
