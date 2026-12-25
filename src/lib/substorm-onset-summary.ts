/**
 * Glance summary of the Onset tile: per-horizon range, base rate, provisional threshold
 * verdict, 60-minute trend, 24-hour maximum and model spread. Pure; no UI strings with
 * numbers are baked in, so components can format them for the outdoor view.
 */
import {
  ONSET_HORIZONS,
  type OnsetHorizon,
  type OnsetModelName,
} from "./substorm-onset-features.ts";
import type { OnsetHistoryResult } from "./substorm-onset-history.ts";
import type { OnsetModelPredictions } from "./substorm-onset-models.ts";

export const ONSET_AGREEMENT_AGREE_PP = 5;
export const ONSET_AGREEMENT_CLOSE_PP = 10;
export const ONSET_TREND_STEADY_PP = 1;
export const ONSET_TREND_SPAN_MINUTES = 60;

export type OnsetHorizonVerdict = "under" | "mixed" | "over";
export type OnsetTrendDirection = "rising" | "falling" | "steady";
export type OnsetModelAgreement = "einig" | "leicht" | "uneinig";

export interface OnsetHorizonSummary {
  horizon: OnsetHorizon;
  lightgbm: number;
  xgboost: number;
  min: number;
  max: number;
  mean: number;
  baseRate: number;
  thresholdLightgbm: number;
  thresholdXgboost: number;
  thresholdLower: number;
  verdict: OnsetHorizonVerdict;
  /** Mean of both models vs 60 minutes earlier, in percentage points; null if not comparable. */
  trendMeanPp: number | null;
  trendDirection: OnsetTrendDirection | null;
  /** Highest value of either model in the reconstructed history window. */
  max24h: number | null;
  max24hMs: number | null;
  max24hModel: OnsetModelName | null;
}

export interface OnsetSummary {
  horizons: Record<OnsetHorizon, OnsetHorizonSummary>;
  overall: OnsetHorizonVerdict;
  headlineHorizon: OnsetHorizon;
  /** Max |LightGBM - XGBoost| at the current issue time, percentage points; null if unavailable. */
  spreadPpMax: number | null;
  agreement: OnsetModelAgreement | null;
  validPoints: number;
  totalPoints: number;
  hasHistory: boolean;
}

function verdictFor(
  lightgbm: number,
  xgboost: number,
  thresholdLightgbm: number,
  thresholdXgboost: number,
): OnsetHorizonVerdict {
  const lgbOver = lightgbm >= thresholdLightgbm;
  const xgbOver = xgboost >= thresholdXgboost;
  if (lgbOver && xgbOver) return "over";
  if (!lgbOver && !xgbOver) return "under";
  return "mixed";
}

function trendDirection(pp: number): OnsetTrendDirection {
  if (Math.abs(pp) < ONSET_TREND_STEADY_PP) return "steady";
  return pp > 0 ? "rising" : "falling";
}

function findPreviousIndex(
  history: OnsetHistoryResult,
  endIndex: number,
  spanMinutes: number,
): number | null {
  const target = history.times[endIndex] - spanMinutes * 60_000;
  let best: number | null = null;
  let bestDistance = Infinity;
  for (let i = endIndex - 1; i >= 0; i--) {
    const distance = Math.abs(history.times[i] - target);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
    if (history.times[i] < target) break;
  }
  const tolerance = Math.max(history.stepMinutes, 1) * 60_000 * 0.6;
  return best !== null && bestDistance <= tolerance ? best : null;
}

export interface BuildOnsetSummaryOptions {
  probabilities: OnsetModelPredictions;
  history: OnsetHistoryResult | null;
  baseRates: Record<OnsetHorizon, number>;
}

/** Build the summary for the outdoor glance block. */
export function buildOnsetSummary(options: BuildOnsetSummaryOptions): OnsetSummary {
  const { probabilities, history, baseRates } = options;
  const horizons = {} as Record<OnsetHorizon, OnsetHorizonSummary>;
  let spreadPpMax: number | null = null;

  for (const horizon of ONSET_HORIZONS) {
    const lgbCell = probabilities.lightgbm[horizon];
    const xgbCell = probabilities.xgboost[horizon];
    const lgb = lgbCell.probability;
    const xgb = xgbCell.probability;
    const thresholdLightgbm = lgbCell.thresholds.alarm_budget_5pct;
    const thresholdXgboost = xgbCell.thresholds.alarm_budget_5pct;
    const thresholdLower = Math.min(thresholdLightgbm, thresholdXgboost);
    const spread = Math.abs(lgb - xgb) * 100;
    spreadPpMax = spreadPpMax === null ? spread : Math.max(spreadPpMax, spread);

    let trendMeanPp: number | null = null;
    let trendDir: OnsetTrendDirection | null = null;
    let max24h: number | null = null;
    let max24hMs: number | null = null;
    let max24hModel: OnsetModelName | null = null;

    if (history) {
      const models: OnsetModelName[] = ["lightgbm", "xgboost"];
      // Max over the whole history window (usually 24 h).
      for (const model of models) {
        const values = history.probabilities[model][horizon];
        for (let i = 0; i < values.length && i < history.times.length; i++) {
          const value = values[i];
          if (value === null || !Number.isFinite(value)) continue;
          if (max24h === null || value > max24h) {
            max24h = value;
            max24hMs = history.times[i];
            max24hModel = model;
          }
        }
      }
      // Latest history point where both models have a value for this horizon.
      let currentIndex = -1;
      for (let i = history.times.length - 1; i >= 0; i--) {
        const l = history.probabilities.lightgbm[horizon][i];
        const x = history.probabilities.xgboost[horizon][i];
        if (l !== null && x !== null && Number.isFinite(l) && Number.isFinite(x)) {
          currentIndex = i;
          break;
        }
      }
      if (currentIndex >= 0) {
        const prevIndex = findPreviousIndex(history, currentIndex, ONSET_TREND_SPAN_MINUTES);
        if (prevIndex !== null) {
          const l0 = history.probabilities.lightgbm[horizon][currentIndex];
          const x0 = history.probabilities.xgboost[horizon][currentIndex];
          const l1 = history.probabilities.lightgbm[horizon][prevIndex];
          const x1 = history.probabilities.xgboost[horizon][prevIndex];
          if (l0 !== null && x0 !== null && l1 !== null && x1 !== null) {
            const deltaPp = ((l0 + x0) / 2 - (l1 + x1) / 2) * 100;
            if (Number.isFinite(deltaPp)) {
              trendMeanPp = deltaPp;
              trendDir = trendDirection(deltaPp);
            }
          }
        }
      }
    }

    horizons[horizon] = {
      horizon,
      lightgbm: lgb,
      xgboost: xgb,
      min: Math.min(lgb, xgb),
      max: Math.max(lgb, xgb),
      mean: (lgb + xgb) / 2,
      baseRate: baseRates[horizon],
      thresholdLightgbm,
      thresholdXgboost,
      thresholdLower,
      verdict: verdictFor(lgb, xgb, thresholdLightgbm, thresholdXgboost),
      trendMeanPp,
      trendDirection: trendDir,
      max24h,
      max24hMs,
      max24hModel,
    };
  }

  const verdicts = ONSET_HORIZONS.map((h) => horizons[h].verdict);
  const overall: OnsetHorizonVerdict = verdicts.includes("over")
    ? "over"
    : verdicts.includes("mixed")
      ? "mixed"
      : "under";
  const preferredTie: OnsetHorizon[] = [60, 30, 15];
  const headlineHorizon: OnsetHorizon =
    preferredTie.find((h) => horizons[h].verdict === overall) ?? 60;

  let agreement: OnsetModelAgreement | null = null;
  if (spreadPpMax !== null) {
    if (spreadPpMax <= ONSET_AGREEMENT_AGREE_PP) agreement = "einig";
    else if (spreadPpMax <= ONSET_AGREEMENT_CLOSE_PP) agreement = "leicht";
    else agreement = "uneinig";
  }

  return {
    horizons,
    overall,
    headlineHorizon,
    spreadPpMax,
    agreement,
    validPoints: history?.validPoints ?? 0,
    totalPoints: history?.totalPoints ?? 0,
    hasHistory: history !== null && history.validPoints > 0,
  };
}
