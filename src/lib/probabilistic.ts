/**
 * Probabilistic substorm-onset model (logistic regression).
 *
 * Coefficients are produced by scripts/train-probabilistic-long.mjs (version 3.0.0):
 *   - training period 2001-2019, validation 2020-2021 (threshold selection only),
 *     chronological test period 2022-2024 (5-min data; 2001-2018 OMNI, 2019-2024 ACE/Kyoto)
 *   - onsets from Newell & Gjerloev (2011) criteria on 1-min AL
 *   - target: onset within the next 60 minutes
 * The earlier model (version 1.0.0, training 2001, test 2002) is reproduced by
 * scripts/train-probabilistic.mjs and documented in VALIDATION.md.
 *
 * Feature extraction below MUST stay identical to the training script.
 * Input series must be on a regular 5-minute grid, oldest first.
 */
import modelJson from "./probabilistic-model.json" with { type: "json" };

export interface FiveMinutePoint {
  t: number; // ms UTC, aligned to 5-min boundaries
  by: number; // nT GSM
  bz: number; // nT GSM
  v: number; // km/s
  n: number; // cm^-3
}

export interface ProbabilisticModel {
  version: string;
  type: string;
  target: string;
  onsetDefinition: string;
  features: string[];
  standardization: { mean: number[]; std: number[] };
  weights: number[];
  bias: number;
  training: { period: string; samples: number; baseRate: number };
  validation: {
    period: string;
    n: number;
    baseRate: number;
    auc: number;
    brier: number;
    tss: number;
    tpr: number;
    fpr: number;
    threshold: number;
  };
  trainMetrics: {
    n: number;
    baseRate: number;
    auc: number;
    brier: number;
    tss: number;
    tpr: number;
    fpr: number;
    threshold: number;
  };
  dataSource: string;
}

export const PROB_MODEL = modelJson as ProbabilisticModel;

export const FEATURE_INFO: Record<
  string,
  { label: string; unit: string; note: string }
> = {
  newell_30: {
    label: "Newell-Reconnectionsrate (30 min)",
    unit: "Newell-Einheiten",
    note: "Mittel der Reconnectionsrate über die letzten 30 Minuten.",
  },
  newell_60: {
    label: "Newell-Reconnectionsrate (60 min)",
    unit: "Newell-Einheiten",
    note: "Mittel über die letzten 60 Minuten.",
  },
  newell_120: {
    label: "Newell-Reconnectionsrate (120 min)",
    unit: "Newell-Einheiten",
    note: "Mittel über die letzten 120 Minuten.",
  },
  newell_240: {
    label: "Newell-Reconnectionsrate (240 min)",
    unit: "Newell-Einheiten",
    note: "Mittel über die letzten 4 Stunden: Energie, die im Schweif geladen wurde.",
  },
  bz_south_60: {
    label: "Südwärts-IMF (60 min)",
    unit: "nT",
    note: "Mittel von max(0, -Bz) über 60 Minuten.",
  },
  bz_south_180: {
    label: "Südwärts-IMF (180 min)",
    unit: "nT",
    note: "Mittel von max(0, -Bz) über 3 Stunden.",
  },
  v_60: {
    label: "Solarwind-Geschwindigkeit (60 min)",
    unit: "100 km/s",
    note: "Mittel über 60 Minuten, in Einheiten von 100 km/s.",
  },
  logn_60: {
    label: "Dichte (60 min, logarithmiert)",
    unit: "log10(cm^-3)",
    note: "Mittel von log10 der Protonendichte über 60 Minuten.",
  },
  newell_trend: {
    label: "Anstieg der Reconnectionsrate",
    unit: "Newell-Einheiten",
    note: "Mittel der letzten 30 Minuten minus Mittel der 30 Minuten davor. Ein Anstieg kann einen Substurm auslösen.",
  },
  bt_60: {
    label: "Querfeldstärke Bt (60 min)",
    unit: "nT",
    note: "Mittel von sqrt(By² + Bz²) über 60 Minuten.",
  },
};

/** Newell et al. (2007, 2008) coupling function (same as in src/lib/windmi.ts). */
export function newellRate(by: number, bz: number, v: number): number {
  const speed = Math.max(Math.abs(v), 1);
  const bt = Math.hypot(by, bz);
  if (!(bt > 0)) return NaN;
  const s = Math.max(0, Math.sin(Math.atan2(by, bz) / 2));
  return Math.pow(speed, 4 / 3) * Math.pow(bt, 2 / 3) * Math.pow(s, 8 / 3);
}

function fillForward(arr: number[]): number[] {
  const out = arr.slice();
  let last = NaN;
  for (let i = 0; i < out.length; i++) {
    if (Number.isFinite(out[i])) last = out[i];
    else out[i] = last;
  }
  return out;
}

function meanRange(a: number[], from: number, to: number): number {
  let s = 0;
  let c = 0;
  for (let i = from; i < to; i++) {
    const x = a[i];
    if (Number.isFinite(x)) {
      s += x;
      c++;
    }
  }
  const need = Math.max(1, Math.floor((to - from) * 0.6));
  return c >= need ? s / c : NaN;
}

export const MIN_SERIES_LENGTH = 49; // 48 intervals + current = 4 h

/** Compute the 10 model features from a 5-min series (oldest first). */
export function computeProbFeatures(series: FiveMinutePoint[]): number[] | null {
  if (series.length < MIN_SERIES_LENGTH) return null;
  const by = fillForward(series.map((p) => p.by));
  const bz = fillForward(series.map((p) => p.bz));
  const v = fillForward(series.map((p) => p.v));
  const n = fillForward(series.map((p) => p.n));
  const N = series.map((_, i) => newellRate(by[i], bz[i], v[i]));
  const bs = series.map((_, i) => Math.max(0, -bz[i]));
  const bt = series.map((_, i) => Math.hypot(by[i], bz[i]));
  const ln = n.map((x) => Math.log10(Math.max(x, 0.01)));

  const i = series.length - 1;
  const features = [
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
  return features.some((x) => !Number.isFinite(x)) ? null : features;
}

export interface FeatureContribution {
  name: string;
  label: string;
  raw: number;
  standardized: number;
  weight: number;
  contribution: number;
}

export interface ProbabilityResult {
  /** Probability of a substorm onset within the next 60 minutes, 0..1. */
  probability: number;
  /** Probability in percent, rounded to one decimal. */
  percent: number;
  logit: number;
  features: FeatureContribution[];
  model: ProbabilisticModel;
}

export function predictOnsetProbability(
  series: FiveMinutePoint[],
  model: ProbabilisticModel = PROB_MODEL,
): ProbabilityResult | null {
  const raw = computeProbFeatures(series);
  if (!raw) return null;

  let logit = model.bias;
  const features: FeatureContribution[] = raw.map((value, idx) => {
    const z = (value - model.standardization.mean[idx]) / model.standardization.std[idx];
    const contribution = model.weights[idx] * z;
    logit += contribution;
    const info = FEATURE_INFO[model.features[idx]];
    return {
      name: model.features[idx],
      label: info?.label ?? model.features[idx],
      raw: value,
      standardized: z,
      weight: model.weights[idx],
      contribution,
    };
  });

  const probability = 1 / (1 + Math.exp(-logit));
  return {
    probability,
    percent: +(probability * 100).toFixed(1),
    logit,
    features,
    model,
  };
}
