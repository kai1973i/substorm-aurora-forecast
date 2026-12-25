/**
 * Causal 64-feature pipeline for the frozen substorm-onset model (Phase 4).
 *
 * The implementation reproduces `substorm_forecast.features.compute_causal_feature_block`
 * and the causal live wiring (`substorm_forecast.live.apply_causal_time_shift` /
 * `build_live_features`) for a single issue time:
 *   - L1 observations are shifted to Earth bow-shock minutes with
 *     `floor_minute(obs + 1_410_000 km / speed)`; duplicate Earth minutes are averaged.
 *   - Only Earth minutes strictly before the issue time `t` are used.
 *   - The 120-minute raw window is `[t - 120 min, t)`. Closed missing runs of at most
 *     5 minutes are forward-filled and masked; open trailing gaps are never filled.
 *   - Statistics over 30/60/120 min use at least ceil(0.5 * window) valid minutes;
 *     `std` uses ddof = 1; `*_last` is the unfilled raw minute `t - 1 min`.
 *   - Couplings Newell, Akasofu epsilon (W) and VBs are computed from filled values.
 *   - Geometry uses the issue time (UTC): Spencer declination, dipole tilt with pole
 *     80.65° N / -72.68° E, UT and season sine/cosine.
 *
 * Feature values are rounded to float32 like the Python feature frame and the boosters'
 * float32 input. Missing values are `NaN` so the tree evaluators can route them natively.
 */

export const ONSET_WINDOW_MINUTES = 120;
export const ONSET_COUPLING_WINDOWS = [30, 60, 120] as const;
export const ONSET_MAX_GAP_MINUTES = 5;
export const ONSET_MIN_VALID_FRACTION = 0.5;
export const ONSET_INTEGRAL_SECONDS = 60;
export const ONSET_HISTORY_MINUTES = 120;
export const ONSET_WINDOW_LOOKBACK_MINUTES = ONSET_WINDOW_MINUTES + ONSET_MAX_GAP_MINUTES + 10;

export const ONSET_HORIZONS = [15, 30, 60] as const;
export type OnsetHorizon = (typeof ONSET_HORIZONS)[number];
export const ONSET_MODEL_NAMES = ['lightgbm', 'xgboost'] as const;
export type OnsetModelName = (typeof ONSET_MODEL_NAMES)[number];

export const ONSET_STAT_VARIABLES = [
  'bt',
  'bx_gsm',
  'by_gsm',
  'bz_gsm',
  'vx',
  'density',
  'temperature',
  'pressure',
] as const;
export type OnsetStatVariable = (typeof ONSET_STAT_VARIABLES)[number];

export const ONSET_FILL_COLUMNS = [...ONSET_STAT_VARIABLES, 'speed'] as const;
export type OnsetFillColumn = (typeof ONSET_FILL_COLUMNS)[number];

export const ONSET_FEATURE_COLUMNS = [
  'bt_mean_120', 'bt_std_120', 'bt_min_120', 'bt_max_120', 'bt_last',
  'bx_gsm_mean_120', 'bx_gsm_std_120', 'bx_gsm_min_120', 'bx_gsm_max_120', 'bx_gsm_last',
  'by_gsm_mean_120', 'by_gsm_std_120', 'by_gsm_min_120', 'by_gsm_max_120', 'by_gsm_last',
  'bz_gsm_mean_120', 'bz_gsm_std_120', 'bz_gsm_min_120', 'bz_gsm_max_120', 'bz_gsm_last',
  'vx_mean_120', 'vx_std_120', 'vx_min_120', 'vx_max_120', 'vx_last',
  'density_mean_120', 'density_std_120', 'density_min_120', 'density_max_120', 'density_last',
  'temperature_mean_120', 'temperature_std_120', 'temperature_min_120', 'temperature_max_120', 'temperature_last',
  'pressure_mean_120', 'pressure_std_120', 'pressure_min_120', 'pressure_max_120', 'pressure_last',
  'newell_int_30', 'newell_int_60', 'newell_int_120',
  'epsilon_int_30', 'epsilon_int_60', 'epsilon_int_120',
  'vbs_int_30', 'vbs_int_60', 'vbs_int_120',
  'newell_cov_30', 'newell_cov_60', 'newell_cov_120',
  'vbs_cov_30', 'vbs_cov_60', 'vbs_cov_120',
  'imf_valid_frac_120', 'plasma_valid_frac_120', 'imf_filled_frac_120', 'plasma_filled_frac_120',
  'dipole_tilt_deg', 'ut_sin', 'ut_cos', 'season_sin', 'season_cos',
] as const;

export const ONSET_PROPAGATION_DISTANCE_KM = 1_410_000;
export const ONSET_MIN_SPEED_KM_S = 150;
export const ONSET_MAX_SPEED_KM_S = 2200;
export const ONSET_MAX_LAG_MINUTES = 180;

const MINUTE_MS = 60_000;
const IMF_COLUMNS = ['bt', 'bx_gsm', 'by_gsm', 'bz_gsm'] as const;
const PLASMA_COLUMNS = ['vx', 'density', 'temperature', 'pressure'] as const;
const PHYSICAL_COLUMNS = [...ONSET_FILL_COLUMNS] as const;

const EARTH_RADIUS_M = 6_371_000;
const L0_M = 7 * EARTH_RADIUS_M;
/** (4*pi/mu0) * (1000 m/s per km/s) * (1e-9 T per nT)^2 * l0^2, in W. */
const EPSILON_FACTOR_W = 1.0e7 * 1000.0 * (1.0e-9) ** 2 * L0_M ** 2;

export interface OnsetRawRow {
  /** Observation/earth minute, aligned to UTC whole minutes (ms). */
  tMs: number;
  bt: number;
  bx_gsm: number;
  by_gsm: number;
  bz_gsm: number;
  vx: number;
  speed: number;
  density: number;
  temperature: number;
  pressure: number;
}

export interface OnsetShiftMeta {
  rowsInput: number;
  rowsShifted: number;
  rowsDroppedMissingSpeed: number;
  rowsDroppedSpeedOutOfRange: number;
  rowsDroppedLagTooLong: number;
}

export interface OnsetShiftResult {
  rows: OnsetRawRow[];
  meta: OnsetShiftMeta;
}

export interface OnsetShiftOptions {
  distanceKm?: number;
  minSpeedKmS?: number;
  maxSpeedKmS?: number;
  maxLagMinutes?: number;
}

export interface OnsetFeatureQuality {
  issueMs: number;
  lastEarthMinuteMs: number;
  tailGapMinutes: number;
  availableRows: number;
  blockMinutes: number;
  rawRowsIn120minWindow: number;
  rawCoverage120: number;
  imfValidFrac120: number;
  plasmaValidFrac120: number;
  imfFilledFrac120: number;
  plasmaFilledFrac120: number;
  newellCov120: number;
  vbsCov120: number;
}

export interface OnsetFeatureResult {
  issueMs: number;
  /** 64 feature values in manifest order (`ONSET_FEATURE_COLUMNS`). */
  features: number[];
  byName: Record<string, number>;
  quality: OnsetFeatureQuality;
}

function finiteOrNaN(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : Number.NaN;
}

function emptyRawRow(tMs: number): OnsetRawRow {
  return {
    tMs,
    bt: Number.NaN,
    bx_gsm: Number.NaN,
    by_gsm: Number.NaN,
    bz_gsm: Number.NaN,
    vx: Number.NaN,
    speed: Number.NaN,
    density: Number.NaN,
    temperature: Number.NaN,
    pressure: Number.NaN,
  };
}

/**
 * Causal L1 → bow-shock Earth-minute shift. Rows without a usable speed (150–2200 km/s),
 * with a lag above 180 min, or with missing speed are dropped. Rows arriving in the same
 * Earth minute are averaged column-wise (ignoring NaN values); `speed` and `pressure` are
 * averaged after the per-row computation, exactly like the Python live path.
 */
export function shiftL1RowsToEarth(rows: readonly OnsetRawRow[], options: OnsetShiftOptions = {}): OnsetShiftResult {
  const distanceKm = options.distanceKm ?? ONSET_PROPAGATION_DISTANCE_KM;
  const minSpeed = options.minSpeedKmS ?? ONSET_MIN_SPEED_KM_S;
  const maxSpeed = options.maxSpeedKmS ?? ONSET_MAX_SPEED_KM_S;
  const maxLagSeconds = (options.maxLagMinutes ?? ONSET_MAX_LAG_MINUTES) * 60;
  const groups = new Map<number, { sums: Record<string, number>; counts: Record<string, number> }>();
  let rowsDroppedMissingSpeed = 0;
  let rowsDroppedSpeedOutOfRange = 0;
  let rowsDroppedLagTooLong = 0;
  for (const row of rows) {
    const speed = row.speed;
    if (!Number.isFinite(speed)) {
      rowsDroppedMissingSpeed++;
      continue;
    }
    if (speed < minSpeed || speed > maxSpeed) {
      rowsDroppedSpeedOutOfRange++;
      continue;
    }
    const lagSeconds = distanceKm / speed;
    if (lagSeconds > maxLagSeconds) {
      rowsDroppedLagTooLong++;
      continue;
    }
    const arrivalMs = Math.floor((row.tMs + lagSeconds * 1000) / MINUTE_MS) * MINUTE_MS;
    let group = groups.get(arrivalMs);
    if (!group) {
      const sums: Record<string, number> = {};
      const counts: Record<string, number> = {};
      for (const column of PHYSICAL_COLUMNS) {
        sums[column] = 0;
        counts[column] = 0;
      }
      group = { sums, counts };
      groups.set(arrivalMs, group);
    }
    for (const column of PHYSICAL_COLUMNS) {
      const value = row[column];
      if (Number.isFinite(value)) {
        group.sums[column] += value;
        group.counts[column] += 1;
      }
    }
  }
  const shifted: OnsetRawRow[] = [];
  for (const tMs of [...groups.keys()].sort((a, b) => a - b)) {
    const group = groups.get(tMs)!;
    const row = emptyRawRow(tMs);
    for (const column of PHYSICAL_COLUMNS) {
      row[column] = group.counts[column] > 0 ? group.sums[column] / group.counts[column] : Number.NaN;
    }
    shifted.push(row);
  }
  return {
    rows: shifted,
    meta: {
      rowsInput: rows.length,
      rowsShifted: shifted.length,
      rowsDroppedMissingSpeed,
      rowsDroppedSpeedOutOfRange,
      rowsDroppedLagTooLong,
    },
  };
}

function countTrailingInvalid(valid: readonly boolean[], cap: number): number {
  let run = 0;
  for (let i = valid.length - 1; i >= 0 && run < cap; i--) {
    if (valid[i]) break;
    run++;
  }
  return run;
}

function effectiveTrailing(rawTrailing: number, maxTrailing: number): number {
  return rawTrailing >= 1 && rawTrailing <= maxTrailing ? rawTrailing : 0;
}

interface WindowSlice {
  start: number;
  end: number;
}

function windowSlice(lastIndex: number, window: number, trailing: number): WindowSlice | null {
  const sourceIndex = lastIndex - trailing;
  if (sourceIndex < 0) return null;
  const effectiveWindow = window - trailing;
  if (effectiveWindow <= 0) return null;
  return { start: Math.max(0, sourceIndex - effectiveWindow + 1), end: sourceIndex };
}

function computeGeometry(issueMs: number): {
  dipole_tilt_deg: number;
  ut_sin: number;
  ut_cos: number;
  season_sin: number;
  season_cos: number;
} {
  const date = new Date(issueMs);
  const year = date.getUTCFullYear();
  const dayOfYear = Math.floor((Date.UTC(year, date.getUTCMonth(), date.getUTCDate()) - Date.UTC(year, 0, 1)) / 86_400_000) + 1;
  const hourFrac = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  const gamma = ((2 * Math.PI) / 365.24) * (dayOfYear - 1 + (hourFrac - 12) / 24);
  const declination =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);
  const subsolarLon = ((180 - 15 * hourFrac) * Math.PI) / 180;
  const poleLat = (80.65 * Math.PI) / 180;
  const poleLon = (-72.68 * Math.PI) / 180;
  const sinPsi =
    Math.cos(declination) * Math.cos(poleLat) * Math.cos(subsolarLon - poleLon) +
    Math.sin(declination) * Math.sin(poleLat);
  const clipped = Math.max(-1, Math.min(1, sinPsi));
  const tiltDeg = (Math.asin(clipped) * 180) / Math.PI;
  const utAngle = ((2 * Math.PI) / 24) * hourFrac;
  const seasonAngle = ((2 * Math.PI) / 365.2422) * (dayOfYear - 1 + hourFrac / 24);
  return {
    dipole_tilt_deg: tiltDeg,
    ut_sin: Math.sin(utAngle),
    ut_cos: Math.cos(utAngle),
    season_sin: Math.sin(seasonAngle),
    season_cos: Math.cos(seasonAngle),
  };
}

/**
 * Compute the 64 causal features for one Earth-time issue minute. Returns `null` when no
 * shifted earth rows exist in the lookback block `[t - 135 min, t)`. The returned quality
 * fields mirror the Python live quality report.
 */
export function computeOnsetFeatures(rows: readonly OnsetRawRow[], issueMs: number): OnsetFeatureResult | null {
  if (!Number.isFinite(issueMs) || issueMs % MINUTE_MS !== 0) {
    throw new RangeError('Onset issue time must be aligned to a whole UTC minute.');
  }
  const issue = issueMs;
  const lookbackStart = issue - ONSET_WINDOW_LOOKBACK_MINUTES * MINUTE_MS;
  const blockEnd = issue - MINUTE_MS;

  const rowMap = new Map<number, OnsetRawRow>();
  for (const row of rows) {
    if (!Number.isFinite(row.tMs)) continue;
    const t = Math.floor(row.tMs / MINUTE_MS) * MINUTE_MS;
    if (t < lookbackStart || t >= issue) continue;
    rowMap.set(t, row);
  }
  if (rowMap.size === 0) return null;
  const times = [...rowMap.keys()].sort((a, b) => a - b);
  const firstMs = times[0];
  const lastAvailableMs = times[times.length - 1];
  const blockMinutes = (blockEnd - firstMs) / MINUTE_MS + 1;
  if (blockMinutes <= 0) return null;

  const raw = {} as Record<OnsetFillColumn, number[]>;
  for (const column of ONSET_FILL_COLUMNS) {
    raw[column] = new Array<number>(blockMinutes).fill(Number.NaN);
  }
  for (const t of times) {
    const index = (t - firstMs) / MINUTE_MS;
    const row = rowMap.get(t)!;
    for (const column of ONSET_FILL_COLUMNS) {
      raw[column][index] = finiteOrNaN(row[column]);
    }
  }

  // Causal forward fill of closed missing runs of total length <= max gap.
  const filled = {} as Record<OnsetFillColumn, number[]>;
  const fillMask = {} as Record<OnsetFillColumn, boolean[]>;
  for (const column of ONSET_FILL_COLUMNS) {
    const source = raw[column];
    const target = source.slice();
    const mask = new Array<boolean>(blockMinutes).fill(false);
    let i = 0;
    while (i < blockMinutes) {
      if (Number.isFinite(source[i])) {
        i++;
        continue;
      }
      let j = i;
      while (j < blockMinutes && !Number.isFinite(source[j])) j++;
      const runLength = j - i;
      if (i > 0 && runLength <= ONSET_MAX_GAP_MINUTES) {
        const previous = source[i - 1];
        for (let k = i; k < j; k++) {
          target[k] = previous;
          mask[k] = true;
        }
      }
      i = j;
    }
    filled[column] = target;
    fillMask[column] = mask;
  }

  const lastIndex = blockMinutes - 1;
  const maxTrailing = Math.min(ONSET_MAX_GAP_MINUTES, 5, ONSET_WINDOW_MINUTES - 1);
  const statMinValid = Math.max(2, Math.ceil(ONSET_MIN_VALID_FRACTION * ONSET_WINDOW_MINUTES));
  const out: Record<string, number> = {};

  const rawValidByColumn = {} as Record<OnsetFillColumn, boolean[]>;
  for (const column of ONSET_FILL_COLUMNS) {
    rawValidByColumn[column] = raw[column].map((v) => Number.isFinite(v));
  }

  // 120-minute window statistics for the eight core physical variables.
  for (const variable of ONSET_STAT_VARIABLES) {
    const rawValues = raw[variable];
    const validRaw = rawValidByColumn[variable];
    const trailingRaw = countTrailingInvalid(validRaw, ONSET_WINDOW_MINUTES);
    const trailing = effectiveTrailing(trailingRaw, maxTrailing);
    const slice = windowSlice(lastIndex, ONSET_WINDOW_MINUTES, trailing);
    let mean = Number.NaN;
    let std = Number.NaN;
    let min = Number.NaN;
    let max = Number.NaN;
    if (slice) {
      const values: number[] = [];
      for (let i = slice.start; i <= slice.end; i++) {
        const v = filled[variable][i];
        if (Number.isFinite(v)) values.push(v);
      }
      if (values.length >= statMinValid) {
        let sum = 0;
        for (const v of values) sum += v;
        mean = sum / values.length;
        if (values.length >= 2) {
          let squares = 0;
          for (const v of values) squares += (v - mean) ** 2;
          std = Math.sqrt(squares / (values.length - 1));
        }
        min = values[0];
        max = values[0];
        for (let i = 1; i < values.length; i++) {
          if (values[i] < min) min = values[i];
          if (values[i] > max) max = values[i];
        }
      }
    }
    out[`${variable}_mean_${ONSET_WINDOW_MINUTES}`] = Math.fround(mean);
    out[`${variable}_std_${ONSET_WINDOW_MINUTES}`] = Math.fround(std);
    out[`${variable}_min_${ONSET_WINDOW_MINUTES}`] = Math.fround(min);
    out[`${variable}_max_${ONSET_WINDOW_MINUTES}`] = Math.fround(max);
    out[`${variable}_last`] = Math.fround(validRaw[lastIndex] ? rawValues[lastIndex] : Number.NaN);
  }

  // Group validity and fill masks over the 120-minute window.
  for (const [prefix, group] of [
    ['imf', IMF_COLUMNS],
    ['plasma', PLASMA_COLUMNS],
  ] as const) {
    const rawGroupValid = raw[group[0]].map((_, i) => group.every((column) => Number.isFinite(raw[column][i])));
    const trailingRaw = countTrailingInvalid(rawGroupValid, ONSET_WINDOW_MINUTES);
    const trailing = effectiveTrailing(trailingRaw, maxTrailing);
    const slice = windowSlice(lastIndex, ONSET_WINDOW_MINUTES, trailing);
    let validCount = 0;
    let filledCount = 0;
    if (slice) {
      for (let i = slice.start; i <= slice.end; i++) {
        if (group.every((column) => Number.isFinite(filled[column][i]))) validCount++;
        if (group.some((column) => fillMask[column][i])) filledCount++;
      }
      out[`${prefix}_valid_frac_${ONSET_WINDOW_MINUTES}`] = Math.fround(validCount / ONSET_WINDOW_MINUTES);
      out[`${prefix}_filled_frac_${ONSET_WINDOW_MINUTES}`] = Math.fround(filledCount / ONSET_WINDOW_MINUTES);
    } else {
      out[`${prefix}_valid_frac_${ONSET_WINDOW_MINUTES}`] = Number.NaN;
      out[`${prefix}_filled_frac_${ONSET_WINDOW_MINUTES}`] = Number.NaN;
    }
  }

  // Pointwise couplings from filled values, rounded to float32 like `compute_couplings`.
  const newell = new Array<number>(blockMinutes).fill(Number.NaN);
  const epsilon = new Array<number>(blockMinutes).fill(Number.NaN);
  const vbs = new Array<number>(blockMinutes).fill(Number.NaN);
  for (let i = 0; i < blockMinutes; i++) {
    const bt = filled.bt[i];
    const by = filled.by_gsm[i];
    const bz = filled.bz_gsm[i];
    const speed = filled.speed[i];
    if (Number.isFinite(bt) && Number.isFinite(by) && Number.isFinite(bz) && Number.isFinite(speed)) {
      const bYz = Math.hypot(by, bz);
      const cosTheta = bYz > 0 ? Math.max(-1, Math.min(1, bz / bYz)) : 1;
      const sinHalf = Math.sqrt(Math.max(0, Math.min(1, (1 - cosTheta) / 2)));
      if (bt >= 0 && speed >= 0) {
        newell[i] = Math.fround(speed ** (4 / 3) * bt ** (2 / 3) * sinHalf ** (8 / 3));
        epsilon[i] = Math.fround(EPSILON_FACTOR_W * speed * (bt * bt) * sinHalf ** 4);
      }
    }
    // VBs needs only Bz and speed (not Bt/By), matching Python compute_couplings.
    if (Number.isFinite(bz) && Number.isFinite(speed) && speed >= 0) {
      vbs[i] = Math.fround(speed * Math.max(0, -bz));
    }
  }

  const couplingColumns: Readonly<Record<string, readonly OnsetFillColumn[]>> = {
    newell: ['bt', 'by_gsm', 'bz_gsm', 'speed'],
    epsilon: ['bt', 'by_gsm', 'bz_gsm', 'speed'],
    vbs: ['bz_gsm', 'speed'],
  };
  const couplingValues: Readonly<Record<string, number[]>> = { newell, epsilon, vbs };
  for (const window of ONSET_COUPLING_WINDOWS) {
    const maxWindowTrailing = Math.min(ONSET_MAX_GAP_MINUTES, 5, window - 1);
    const minCouplingValid = Math.max(1, Math.ceil(ONSET_MIN_VALID_FRACTION * window));
    for (const name of ['newell', 'epsilon', 'vbs'] as const) {
      const inputs = couplingColumns[name];
      const rawInputsValid = raw[inputs[0]].map((_, i) => inputs.every((column) => Number.isFinite(raw[column][i])));
      const trailingRaw = countTrailingInvalid(rawInputsValid, window);
      const trailing = trailingRaw >= 1 && trailingRaw <= maxWindowTrailing ? trailingRaw : 0;
      const slice = windowSlice(lastIndex, window, trailing);
      let validCount = 0;
      let sum = 0;
      if (slice) {
        for (let i = slice.start; i <= slice.end; i++) {
          const v = couplingValues[name][i];
          if (Number.isFinite(v)) {
            validCount++;
            sum += v;
          }
        }
      }
      const mean = slice && validCount >= minCouplingValid ? sum / validCount : Number.NaN;
      out[`${name}_int_${window}`] = Math.fround(mean * window * ONSET_INTEGRAL_SECONDS);
      if (name !== 'epsilon') {
        out[`${name}_cov_${window}`] = Math.fround(slice ? validCount / window : Number.NaN);
      }
    }
  }

  const geometry = computeGeometry(issue);
  out.dipole_tilt_deg = Math.fround(geometry.dipole_tilt_deg);
  out.ut_sin = Math.fround(geometry.ut_sin);
  out.ut_cos = Math.fround(geometry.ut_cos);
  out.season_sin = Math.fround(geometry.season_sin);
  out.season_cos = Math.fround(geometry.season_cos);

  const features = ONSET_FEATURE_COLUMNS.map((name) => {
    const value = out[name];
    if (value === undefined) throw new Error(`Missing onset feature: ${name}`);
    return value;
  });

  let windowRows = 0;
  const windowStart = issue - ONSET_WINDOW_MINUTES * MINUTE_MS;
  for (const t of times) {
    if (t >= windowStart && t < issue) windowRows++;
  }

  const quality: OnsetFeatureQuality = {
    issueMs: issue,
    lastEarthMinuteMs: lastAvailableMs,
    tailGapMinutes: Math.max(0, (blockEnd - lastAvailableMs) / MINUTE_MS),
    availableRows: times.length,
    blockMinutes,
    rawRowsIn120minWindow: windowRows,
    rawCoverage120: Math.min(1, windowRows / ONSET_WINDOW_MINUTES),
    imfValidFrac120: out.imf_valid_frac_120,
    plasmaValidFrac120: out.plasma_valid_frac_120,
    imfFilledFrac120: out.imf_filled_frac_120,
    plasmaFilledFrac120: out.plasma_filled_frac_120,
    newellCov120: out.newell_cov_120,
    vbsCov120: out.vbs_cov_120,
  };

  return { issueMs: issue, features, byName: out, quality };
}

export interface OnsetInputContext {
  btLast: number | null;
  bzLast: number | null;
  vxLast: number | null;
  densityLast: number | null;
  newell60: number | null;
}

const INPUT_CONTEXT_INDEX = {
  btLast: ONSET_FEATURE_COLUMNS.indexOf("bt_last"),
  bzLast: ONSET_FEATURE_COLUMNS.indexOf("bz_gsm_last"),
  vxLast: ONSET_FEATURE_COLUMNS.indexOf("vx_last"),
  densityLast: ONSET_FEATURE_COLUMNS.indexOf("density_last"),
  newell60: ONSET_FEATURE_COLUMNS.indexOf("newell_int_60"),
} as const;

function finiteInput(value: number | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Compact current-input summary for archive, monitoring and context display. */
export function extractOnsetInputContext(features: readonly number[]): OnsetInputContext {
  return {
    btLast: finiteInput(features[INPUT_CONTEXT_INDEX.btLast]),
    bzLast: finiteInput(features[INPUT_CONTEXT_INDEX.bzLast]),
    vxLast: finiteInput(features[INPUT_CONTEXT_INDEX.vxLast]),
    densityLast: finiteInput(features[INPUT_CONTEXT_INDEX.densityLast]),
    newell60: finiteInput(features[INPUT_CONTEXT_INDEX.newell60]),
  };
}
