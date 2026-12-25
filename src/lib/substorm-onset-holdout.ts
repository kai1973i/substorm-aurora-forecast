/**
 * Frozen holdout and calibration metrics of the Phase-4 substorm-onset tile.
 *
 * `public/data/onset-holdout.json` contains aggregated values only, extracted
 * from the one-time Phase-3 holdout evaluation of the source project
 * (Newell & Gjerloev 2011 labels, Holdout 2024-01-01 to 2026-10-31). The
 * values were frozen before the holdout and are not recalculated for this app.
 */
import raw from "../../public/data/onset-holdout.json";
import type { OnsetHorizon } from "./substorm-onset-features.ts";

export type OnsetHoldoutModelName = "lightgbm" | "xgboost";
export type OnsetHoldoutHorizon = "15" | "30" | "60";
export type OnsetHoldoutPointName =
  | "tss_optimal"
  | "alarm_budget_1pct"
  | "alarm_budget_5pct";

export interface OnsetHoldoutOverall {
  n: number;
  positives: number;
  prevalence: number;
  tss: number;
  hss: number;
  precision: number;
  recall: number;
  prAuc: number;
  brier: number;
  falseAlarmsPerDay: number;
  alarmRate: number;
}

export interface OnsetHoldoutBin {
  bin: number;
  lower: number;
  upper: number;
  count: number;
  meanPredicted: number;
  observedRate: number;
  absGap: number;
}

export interface OnsetHoldoutOperatingPoint {
  threshold: number;
  calibrationTss: number;
  calibrationAlarmRate: number;
  tss: number;
  hss: number;
  precision: number;
  recall: number;
  falseAlarmsPerDay: number;
  alarmRate: number;
}

export interface OnsetHoldoutEntry {
  thresholds: Record<OnsetHoldoutPointName, number>;
  calibrationPositiveRate: number;
  overall: OnsetHoldoutOverall;
  reliability: {
    n: number;
    ece: number;
    maxAbsGap: number;
    tailGap: number | null;
    bins: OnsetHoldoutBin[];
  };
  operatingPoints: Record<OnsetHoldoutPointName, OnsetHoldoutOperatingPoint>;
}

export interface OnsetHoldoutData {
  schema: string;
  source: string;
  evaluatedAt: string;
  holdout: {
    start: string;
    endExclusive: string;
    lastIssue: string;
    rows: number;
    onsets: number;
    labelSource: string;
    labelSourceId: string;
    positiveRates: Record<OnsetHoldoutHorizon, number>;
    oneTimeEvaluation: boolean;
    evaluationCount: number;
    frozenBeforeHoldout: boolean;
    noHoldoutTuning: boolean;
    noSecondEvaluation: boolean;
  };
  calibration: {
    method: string;
    windowDays: number;
    start: string;
    endExclusive: string;
    rows: number;
    inheritedUnchanged: boolean;
  };
  models: Record<OnsetHoldoutModelName, Record<OnsetHoldoutHorizon, OnsetHoldoutEntry>>;
}

export const ONSET_HOLDOUT = raw as unknown as OnsetHoldoutData;

export const ONSET_HOLDOUT_MODEL_NAMES: OnsetHoldoutModelName[] = ["lightgbm", "xgboost"];
export const ONSET_HOLDOUT_HORIZONS: OnsetHoldoutHorizon[] = ["15", "30", "60"];
export const ONSET_HOLDOUT_POINTS: OnsetHoldoutPointName[] = [
  "tss_optimal",
  "alarm_budget_1pct",
  "alarm_budget_5pct",
];

export const ONSET_HOLDOUT_MODEL_LABELS: Record<OnsetHoldoutModelName, string> = {
  lightgbm: "LightGBM",
  xgboost: "XGBoost",
};

export const ONSET_HOLDOUT_POINT_LABELS: Record<OnsetHoldoutPointName, string> = {
  tss_optimal: "TSS-optimal",
  alarm_budget_1pct: "1-%-Alarmbudget",
  alarm_budget_5pct: "5-%-Alarmbudget",
};

export interface OnsetHoldoutEntryWithKey {
  model: OnsetHoldoutModelName;
  horizon: OnsetHoldoutHorizon;
  entry: OnsetHoldoutEntry;
}

/** All six model/horizon entries in display order (LightGBM, XGBoost; 15, 30, 60). */
export function onsetHoldoutEntries(): OnsetHoldoutEntryWithKey[] {
  const entries: OnsetHoldoutEntryWithKey[] = [];
  for (const model of ONSET_HOLDOUT_MODEL_NAMES) {
    for (const horizon of ONSET_HOLDOUT_HORIZONS) {
      entries.push({ model, horizon, entry: ONSET_HOLDOUT.models[model][horizon] });
    }
  }
  return entries;
}

export interface OnsetHoldoutSummary {
  rows: number;
  onsets: number;
  tssMin: number;
  tssMax: number;
  brierMin: number;
  brierMax: number;
  eceMin: number;
  eceMax: number;
}

/** Min/max ranges across all six entries for the compact tile summary line. */
/** Observed onset rates per horizon in the frozen holdout (2024-01-01 to 2026-10-31). */
export function onsetHoldoutBaseRates(): Record<OnsetHorizon, number> {
  return {
    15: ONSET_HOLDOUT.holdout.positiveRates["15"],
    30: ONSET_HOLDOUT.holdout.positiveRates["30"],
    60: ONSET_HOLDOUT.holdout.positiveRates["60"],
  };
}

export function onsetHoldoutSummary(): OnsetHoldoutSummary {
  const entries = onsetHoldoutEntries().map((e) => e.entry);
  const min = (values: number[]) => Math.min(...values);
  const max = (values: number[]) => Math.max(...values);
  return {
    rows: ONSET_HOLDOUT.holdout.rows,
    onsets: ONSET_HOLDOUT.holdout.onsets,
    tssMin: min(entries.map((e) => e.overall.tss)),
    tssMax: max(entries.map((e) => e.overall.tss)),
    brierMin: min(entries.map((e) => e.overall.brier)),
    brierMax: max(entries.map((e) => e.overall.brier)),
    eceMin: min(entries.map((e) => e.reliability.ece)),
    eceMax: max(entries.map((e) => e.reliability.ece)),
  };
}
