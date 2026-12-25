/**
 * Retrospective 24-hour history for the frozen Phase-4 onset probabilities.
 *
 * The SWPC RTSW payloads fetched by `src/lib/live.ts` carry roughly the last 24 h of
 * 1-minute observations of the active source. For every grid point (default: 15-minute
 * grid from `issue - 24 h` to `issue`), this module:
 *   1. shifts the active-source L1 rows causally to Earth minutes (same as the tile),
 *   2. builds the 64 causal features for that historical issue time,
 *   3. applies the same minimum quality as the tile (>= 50 % raw coverage in the
 *      120-minute window, >= 50 % valid IMF and plasma minutes, tail gap <= 15 min), and
 *   4. scores LightGBM and XGBoost for 15/30/60 min with the frozen calibrators.
 *
 * Points without sufficient history or coverage stay `null` (never 0, never interpolated).
 * The history is computed retrospectively from the current raw payload; it is not a stored
 * operational log.
 */
import {
  ONSET_HORIZONS,
  ONSET_MODEL_NAMES,
  computeOnsetFeatures,
  shiftL1RowsToEarth,
  type OnsetHorizon,
  type OnsetModelName,
} from "./substorm-onset-features.ts";
import { predictOnsetModels, type OnsetModelSet } from "./substorm-onset-models.ts";
import {
  ONSET_MAX_DATA_AGE_MINUTES,
  ONSET_MIN_COVERAGE,
  type OnsetLiveData,
} from "./substorm-onset.ts";

export const ONSET_HISTORY_HOURS = 24;
export const ONSET_HISTORY_STEP_MINUTES = 15;
/** Number of grid points including both ends of the 24 h window (97 at 15-minute steps). */
export const ONSET_HISTORY_POINTS =
  (ONSET_HISTORY_HOURS * 60) / ONSET_HISTORY_STEP_MINUTES + 1;

const MINUTE_MS = 60_000;

export type OnsetHistorySeries = Record<
  OnsetModelName,
  Record<OnsetHorizon, (number | null)[]>
>;

export interface OnsetHistoryResult {
  /** Issue time of the current live tile (raw newest minute + 1 minute). */
  issueMs: number;
  /** Start of the 24 h window. */
  fromMs: number;
  /** End of the window; equals `issueMs`. */
  toMs: number;
  hours: number;
  stepMinutes: number;
  /** Ascending grid of issue times (UTC ms, whole minutes). */
  times: number[];
  /** Calibrated probabilities per model/horizon, aligned with `times`; `null` where no value is emitted. */
  probabilities: OnsetHistorySeries;
  validPoints: number;
  totalPoints: number;
  firstValidMs: number | null;
  lastValidMs: number | null;
}

export interface OnsetHistoryOptions {
  data: OnsetLiveData;
  models: OnsetModelSet;
  /** Defaults to newest raw minute of `data` + 1 minute (the current tile's issue time). */
  issueMs?: number;
  /** Defaults to 24. */
  hours?: number;
  /** Defaults to 15. */
  stepMinutes?: number;
}

export function onsetIssueMsForReference(referenceMs: number): number {
  return Math.floor(referenceMs / MINUTE_MS) * MINUTE_MS + MINUTE_MS;
}

/** Build the causal 24 h probability history. Pure and deterministic for equal inputs. */
export function buildOnsetHistory(options: OnsetHistoryOptions): OnsetHistoryResult {
  const { data, models } = options;
  const hours = options.hours ?? ONSET_HISTORY_HOURS;
  const stepMinutes = options.stepMinutes ?? ONSET_HISTORY_STEP_MINUTES;
  if (!Number.isFinite(hours) || hours <= 0) {
    throw new RangeError("Verlaufsdauer muss positiv sein.");
  }
  if (!Number.isInteger(stepMinutes) || stepMinutes <= 0) {
    throw new RangeError("Verlaufsschritt muss eine positive ganze Minutenzahl sein.");
  }
  const issueMs = options.issueMs ?? onsetIssueMsForReference(data.referenceMs);
  if (!Number.isFinite(issueMs) || issueMs % MINUTE_MS !== 0) {
    throw new RangeError("Ausgabezeit des Verlaufs muss auf eine ganze UTC-Minute fallen.");
  }

  const totalPoints = Math.floor((hours * 60) / stepMinutes) + 1;
  const fromMs = issueMs - (totalPoints - 1) * stepMinutes * MINUTE_MS;
  const times: number[] = [];
  for (let i = 0; i < totalPoints; i++) {
    times.push(fromMs + i * stepMinutes * MINUTE_MS);
  }

  const probabilities = {} as OnsetHistorySeries;
  for (const model of ONSET_MODEL_NAMES) {
    probabilities[model] = {} as Record<OnsetHorizon, (number | null)[]>;
    for (const horizon of ONSET_HORIZONS) {
      probabilities[model][horizon] = [];
    }
  }

  const shifted = shiftL1RowsToEarth(data.rawRows);
  let validPoints = 0;
  let firstValidMs: number | null = null;
  let lastValidMs: number | null = null;

  for (const issue of times) {
    const featureResult = computeOnsetFeatures(shifted.rows, issue);
    let probabilitiesForIssue: ReturnType<typeof predictOnsetModels> | null = null;
    if (featureResult) {
      const q = featureResult.quality;
      const coverageOk =
        Number.isFinite(q.rawCoverage120) &&
        q.rawCoverage120 >= ONSET_MIN_COVERAGE &&
        Number.isFinite(q.imfValidFrac120) &&
        q.imfValidFrac120 >= ONSET_MIN_COVERAGE &&
        Number.isFinite(q.plasmaValidFrac120) &&
        q.plasmaValidFrac120 >= ONSET_MIN_COVERAGE;
      const tailGapOk =
        Number.isFinite(q.tailGapMinutes) &&
        q.tailGapMinutes <= ONSET_MAX_DATA_AGE_MINUTES;
      if (coverageOk && tailGapOk) {
        probabilitiesForIssue = predictOnsetModels(models, featureResult.features);
      }
    }
    if (probabilitiesForIssue) {
      validPoints++;
      if (firstValidMs === null) firstValidMs = issue;
      lastValidMs = issue;
      for (const model of ONSET_MODEL_NAMES) {
        for (const horizon of ONSET_HORIZONS) {
          probabilities[model][horizon].push(probabilitiesForIssue[model][horizon].probability);
        }
      }
    } else {
      for (const model of ONSET_MODEL_NAMES) {
        for (const horizon of ONSET_HORIZONS) {
          probabilities[model][horizon].push(null);
        }
      }
    }
  }

  return {
    issueMs,
    fromMs,
    toMs: issueMs,
    hours,
    stepMinutes,
    times,
    probabilities,
    validPoints,
    totalPoints,
    firstValidMs,
    lastValidMs,
  };
}
