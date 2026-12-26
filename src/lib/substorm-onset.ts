/**
 * Live wiring and status builder for the frozen v5 substorm-onset tile.
 *
 * The browser fetches the NOAA SWPC RTSW 1-minute raw payloads (`rtsw_mag_1m.json`,
 * `rtsw_wind_1m.json`). Source policy (same as the Python live path): SOLAR-1 primary,
 * ACE backup only, never mix sources, DSCOVR and IMAP are never used. Only rows with
 * `active` set for the chosen source are kept. Raw rows are merged by observation minute,
 * shifted causally to Earth bow-shock minutes and scored with the frozen LightGBM/XGBoost
 * boosters for 15/30/60 min. Missing values stay NaN and are never replaced by 0.
 *
 * Probabilities are only emitted when the same minimum input quality as the Python live
 * path is met (>= 50 % raw coverage in the 120-min window, >= 50 % valid IMF and plasma
 * minutes). Otherwise the tile says "Keine Aussage – Eingaben unvollständig".
 *
 * Independently of coverage, no probabilities are emitted when the newest observation
 * of the active source is older than 15 minutes relative to the evaluation time
 * (`nowMs`, default `Date.now()`): the tile then says "Keine Aussage – SWPC-Daten
 * veraltet". The 15-minute limit matches `max_data_age_minutes` of the Python live path.
 */

import {
  ONSET_FEATURE_COLUMNS,
  ONSET_HISTORY_MINUTES,
  ONSET_HORIZONS,
  ONSET_MODEL_NAMES,
  computeOnsetFeatures,
  extractOnsetInputContext,
  shiftL1RowsToEarth,
  type OnsetFeatureQuality,
  type OnsetInputContext,
  type OnsetModelName,
  type OnsetRawRow,
} from "./substorm-onset-features.ts";
import {
  loadSubstormOnsetModels,
  predictOnsetModels,
  type OnsetModelPredictions,
  type OnsetModelSet,
} from "./substorm-onset-models.ts";

export const ONSET_PRIMARY_SOURCE = "SOLAR1";
export const ONSET_BACKUP_SOURCE = "ACE";
export const ONSET_MIN_COVERAGE = 0.5;
export const ONSET_MAX_DATA_AGE_MINUTES = 15;

const ALLOWED_SOURCES = new Set<string>([ONSET_PRIMARY_SOURCE, ONSET_BACKUP_SOURCE]);
const FORBIDDEN_SOURCES = new Set<string>(["DSCOVR", "IMAP"]);
const MINUTE_MS = 60_000;
const SOURCE_POLICY_NOTE =
  "SOLAR-1 primär, ACE nur als Backup; Quellen werden nie gemischt; DSCOVR und IMAP werden nie verwendet";

export const SUBSTORM_ONSET_MODEL_NOTE =
  "v5-Modell (LightGBM + XGBoost, je 100 Bäume) · 99 Features (64 Basis + 35 erweiterte, 360-min-Kontext) · Kalibrierung isotonic_linear auf 2025-11-01 bis 2026-10-31 · vx = proton_vx_gse (GSE), Rückfall −speed nur bei fehlendem Wert · Labels nur Newell & Gjerloev (2011) · Testfenster 2026-11 bis 2027-10 gesperrt und nicht ausgewertet · kein operativer Betriebspunkt festgelegt.";
export const SUBSTORM_ONSET_METHOD_NOTE =
  "Substurm-Onset-Modell (v5) · 15/30/60 min · kalibrierte Wahrscheinlichkeiten · keine operationelle Warnung · keine Wahrscheinlichkeit bei Datenalter > 15 min · Erdzeit kausal aus L1: floor_minute(obs + 1.410.000 km / speed), Zeilen mit speed außerhalb 150–2200 km/s oder Lag > 180 min entfallen · Quelle SOLAR-1 primär, ACE nur Backup, nie gemischt; DSCOVR/IMAP nie verwendet.";

/* -------------------------------------------------------------------------- */
/* SWPC raw payloads -> selected active source rows                            */
/* -------------------------------------------------------------------------- */

export interface OnsetLiveData {
  source: typeof ONSET_PRIMARY_SOURCE | typeof ONSET_BACKUP_SOURCE;
  fallbackUsed: boolean;
  /** Merged raw L1 observations of the chosen active source (before the Earth shift). */
  rawRows: OnsetRawRow[];
  /** Newest observation minute (UTC ms) across the selected source's rows. */
  referenceMs: number;
  /** DSCOVR/IMAP rows found in the payloads; counted, ignored and never used. */
  ignoredForbiddenRows: number;
}

export interface OnsetLiveDataResult {
  data: OnsetLiveData | null;
  error: string | null;
}

type SwpcRecord = Record<string, unknown>;

interface SourceMagRow {
  minuteMs: number;
  source: string;
  active: boolean;
  bt: number;
  bx_gsm: number;
  by_gsm: number;
  bz_gsm: number;
}

interface SourceWindRow {
  minuteMs: number;
  source: string;
  active: boolean;
  speed: number;
  vxGse: number;
  density: number;
  temperature: number;
}

function isRecord(value: unknown): value is SwpcRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finiteOrNaN(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : Number.NaN;
}

function parseSwpcTime(value: unknown): number {
  if (typeof value !== "string") return Number.NaN;
  const text = value.trim();
  if (!text) return Number.NaN;
  // SWPC time_tag has no timezone suffix but is UTC.
  const ms = Date.parse(/[Zz]|[+-]\d\d:?\d\d$/.test(text) ? text : `${text}Z`);
  return Number.isFinite(ms) ? ms : Number.NaN;
}

function normalizeSource(value: unknown): string {
  return typeof value === "string" ? value.trim().toUpperCase() : "";
}

/** Mirrors `_as_bool` of the Python live loader. */
function asBool(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (value === null || value === undefined) return false;
  if (typeof value === "number") return value !== 0 || Number.isNaN(value);
  return ["true", "1", "yes", "active"].includes(String(value).trim().toLowerCase());
}

function rowsHaveActiveColumn(rows: readonly unknown[]): boolean {
  return rows.some((row) => isRecord(row) && Object.prototype.hasOwnProperty.call(row, "active"));
}

function rowActive(row: SwpcRecord, hasActiveColumn: boolean): boolean {
  // Python treats a missing `active` column as true; a missing key in an existing column
  // behaves like NaN in pandas and is also truthy there.
  if (!hasActiveColumn) return true;
  if (!Object.prototype.hasOwnProperty.call(row, "active")) return true;
  return asBool(row.active);
}

function parseMagRows(payload: readonly unknown[]): SourceMagRow[] {
  const hasActiveColumn = rowsHaveActiveColumn(payload);
  const out: SourceMagRow[] = [];
  for (const raw of payload) {
    if (!isRecord(raw)) continue;
    const timeMs = parseSwpcTime(raw.time_tag);
    if (!Number.isFinite(timeMs)) continue;
    out.push({
      minuteMs: Math.floor(timeMs / MINUTE_MS) * MINUTE_MS,
      source: normalizeSource(raw.source),
      active: rowActive(raw, hasActiveColumn),
      bt: finiteOrNaN(raw.bt),
      bx_gsm: finiteOrNaN(raw.bx_gsm),
      by_gsm: finiteOrNaN(raw.by_gsm),
      bz_gsm: finiteOrNaN(raw.bz_gsm),
    });
  }
  return out;
}

function parseWindRows(payload: readonly unknown[]): SourceWindRow[] {
  const hasActiveColumn = rowsHaveActiveColumn(payload);
  const out: SourceWindRow[] = [];
  for (const raw of payload) {
    if (!isRecord(raw)) continue;
    const timeMs = parseSwpcTime(raw.time_tag);
    if (!Number.isFinite(timeMs)) continue;
    out.push({
      minuteMs: Math.floor(timeMs / MINUTE_MS) * MINUTE_MS,
      source: normalizeSource(raw.source),
      active: rowActive(raw, hasActiveColumn),
      speed: finiteOrNaN(raw.proton_speed),
      vxGse: finiteOrNaN(raw.proton_vx_gse),
      density: finiteOrNaN(raw.proton_density),
      temperature: finiteOrNaN(raw.proton_temperature),
    });
  }
  return out;
}

/**
 * Apply the SOLAR-1 primary / ACE backup source policy to the two SWPC payloads and
 * return the merged raw rows of the chosen source. Never mixes sources, never uses
 * DSCOVR or IMAP. Returns a German user-facing error instead of throwing.
 */
export function buildOnsetLiveData(magPayload: unknown, windPayload: unknown): OnsetLiveDataResult {
  if (
    !Array.isArray(magPayload) ||
    magPayload.length === 0 ||
    !Array.isArray(windPayload) ||
    windPayload.length === 0
  ) {
    return {
      data: null,
      error:
        "NOAA SWPC liefert derzeit keine vollständigen 1-Minuten-Rohdaten (Magnetfeld oder Plasma fehlt).",
    };
  }
  const mag = parseMagRows(magPayload);
  const wind = parseWindRows(windPayload);
  const ignoredForbiddenRows = [...mag, ...wind].filter((row) =>
    FORBIDDEN_SOURCES.has(row.source),
  ).length;

  const activeSources = new Set<string>();
  for (const row of [...mag, ...wind]) {
    if (row.active && ALLOWED_SOURCES.has(row.source)) activeSources.add(row.source);
  }
  let chosen: typeof ONSET_PRIMARY_SOURCE | typeof ONSET_BACKUP_SOURCE | null = null;
  if (activeSources.has(ONSET_PRIMARY_SOURCE)) chosen = ONSET_PRIMARY_SOURCE;
  else if (activeSources.has(ONSET_BACKUP_SOURCE)) chosen = ONSET_BACKUP_SOURCE;
  if (chosen === null) {
    return {
      data: null,
      error: `Keine aktive zulässige SWPC-Quelle: SWPC meldet weder SOLAR-1 noch ACE als aktiv (${SOURCE_POLICY_NOTE}).`,
    };
  }

  const magByMinute = new Map<number, SourceMagRow>();
  for (const row of mag) {
    if (row.active && row.source === chosen) magByMinute.set(row.minuteMs, row);
  }
  const windByMinute = new Map<number, SourceWindRow>();
  for (const row of wind) {
    if (row.active && row.source === chosen) windByMinute.set(row.minuteMs, row);
  }

  const minutes = [...new Set([...magByMinute.keys(), ...windByMinute.keys()])].sort(
    (a, b) => a - b,
  );
  const rawRows: OnsetRawRow[] = [];
  for (const tMs of minutes) {
    const m = magByMinute.get(tMs);
    const w = windByMinute.get(tMs);
    const speed = w ? w.speed : Number.NaN;
    const vxGse = w ? w.vxGse : Number.NaN;
    const density = w ? w.density : Number.NaN;
    const temperature = w ? w.temperature : Number.NaN;
    const vx = Number.isFinite(vxGse) ? vxGse : Number.isFinite(speed) ? -speed : Number.NaN;
    // OMNI HRO format footnote G: flow pressure = 2e-6 * Np * Vp^2 nPa.
    const pressure =
      Number.isFinite(density) && Number.isFinite(speed)
        ? 2.0e-6 * density * speed * speed
        : Number.NaN;
    const row: OnsetRawRow = {
      tMs,
      bt: m ? m.bt : Number.NaN,
      bx_gsm: m ? m.bx_gsm : Number.NaN,
      by_gsm: m ? m.by_gsm : Number.NaN,
      bz_gsm: m ? m.bz_gsm : Number.NaN,
      vx,
      speed,
      density,
      temperature,
      pressure,
    };
    const hasAnyPhysicalValue = [
      row.bt,
      row.bx_gsm,
      row.by_gsm,
      row.bz_gsm,
      row.vx,
      row.speed,
      row.density,
      row.temperature,
      row.pressure,
    ].some((value) => Number.isFinite(value));
    if (hasAnyPhysicalValue) rawRows.push(row);
  }

  if (rawRows.length === 0) {
    return {
      data: null,
      error: `Die aktive SWPC-Quelle ${chosen} hat als aktiv markierte Zeilen, aber keine nutzbaren Messwerte.`,
    };
  }
  return {
    data: {
      source: chosen,
      fallbackUsed: chosen === ONSET_BACKUP_SOURCE,
      rawRows,
      referenceMs: rawRows[rawRows.length - 1].tMs,
      ignoredForbiddenRows,
    },
    error: null,
  };
}

/* -------------------------------------------------------------------------- */
/* Status builder for the tile                                                 */
/* -------------------------------------------------------------------------- */

export type OnsetModelLoadState = "loading" | "ready" | "error";
export type SubstormOnsetStatusKind =
  | "loading"
  | "model_error"
  | "data_error"
  | "stale"
  | "incomplete"
  | "ok";

export interface SubstormOnsetInput {
  data: OnsetLiveData | null;
  dataError?: string | null;
  models?: OnsetModelSet | null;
  modelState?: OnsetModelLoadState;
  /** Evaluation time (UTC ms) for the data-age check; defaults to Date.now(). */
  nowMs?: number;
}

export interface SubstormOnsetQuality {
  issueMs: number;
  lastEarthMinuteMs: number | null;
  tailGapMinutes: number | null;
  rawRowsIn120minWindow: number;
  rawCoverage120: number;
  imfValidFrac120: number;
  plasmaValidFrac120: number;
  imfFilledFrac120: number;
  plasmaFilledFrac120: number;
  newellCov120: number;
  vbsCov120: number;
}

export interface SubstormOnsetStatus {
  status: SubstormOnsetStatusKind;
  issueMs: number | null;
  /** Age of the newest raw observation of the active source, in minutes rounded up; null without data. */
  dataAgeMinutes: number | null;
  headline: string;
  detail: string;
  historyMinutes: typeof ONSET_HISTORY_MINUTES;
  horizons: typeof ONSET_HORIZONS;
  modelNames: typeof ONSET_MODEL_NAMES;
  featureCount: typeof ONSET_FEATURE_COLUMNS.length;
  /** Present only when status === 'ok'. */
  probabilities: OnsetModelPredictions | null;
  quality: SubstormOnsetQuality | null;
  /** Key last input values (feature units) when features were computed; null otherwise. */
  inputsContext: OnsetInputContext | null;
  inputsText: string;
  modelNote: string;
  methodNote: string;
  /** Chosen active SWPC source ('SOLAR1' or 'ACE'); null without live data. */
  source: string | null;
  fallbackUsed: boolean;
}

function issueForReference(referenceMs: number): number {
  return Math.floor(referenceMs / MINUTE_MS) * MINUTE_MS + MINUTE_MS;
}

function percent(value: number): string {
  if (!Number.isFinite(value)) return "–";
  return `${(value * 100).toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
}

type OnsetFeatureQualityLike = Pick<
  OnsetFeatureQuality,
  "rawCoverage120" | "imfValidFrac120" | "plasmaValidFrac120"
>;

function incompleteDetail(quality: OnsetFeatureQualityLike): string {
  const missing: string[] = [];
  if (!Number.isFinite(quality.rawCoverage120) || quality.rawCoverage120 < ONSET_MIN_COVERAGE) {
    missing.push(`Rohabdeckung 120 min ${percent(quality.rawCoverage120)} (< 50 %)`);
  }
  if (!Number.isFinite(quality.imfValidFrac120) || quality.imfValidFrac120 < ONSET_MIN_COVERAGE) {
    missing.push(`IMF gültig ${percent(quality.imfValidFrac120)} (< 50 %)`);
  }
  if (!Number.isFinite(quality.plasmaValidFrac120) || quality.plasmaValidFrac120 < ONSET_MIN_COVERAGE) {
    missing.push(`Plasma gültig ${percent(quality.plasmaValidFrac120)} (< 50 %)`);
  }
  return `Keine Aussage – Eingaben unvollständig: ${missing.join(" · ")}. Benötigt werden 120 Minuten Erdzeit im 1-Minuten-Raster vor der Ausgabezeit mit mindestens 50 % Abdeckung und mindestens 50 % gültigen IMF- bzw. Plasma-Minuten; Lücken ≤ 5 min werden kausal vorwärts gefüllt, offene Randlücken nicht.`;
}

function qualityFromFeatures(quality: OnsetFeatureQuality): SubstormOnsetQuality {
  return {
    issueMs: quality.issueMs,
    lastEarthMinuteMs: quality.lastEarthMinuteMs,
    tailGapMinutes: quality.tailGapMinutes,
    rawRowsIn120minWindow: quality.rawRowsIn120minWindow,
    rawCoverage120: quality.rawCoverage120,
    imfValidFrac120: quality.imfValidFrac120,
    plasmaValidFrac120: quality.plasmaValidFrac120,
    imfFilledFrac120: quality.imfFilledFrac120,
    plasmaFilledFrac120: quality.plasmaFilledFrac120,
    newellCov120: quality.newellCov120,
    vbsCov120: quality.vbsCov120,
  };
}

function inputsTextFor(quality: SubstormOnsetQuality | null): string {
  if (!quality) {
    return "99 Features · 120-min-Basis / 360-min-Kontext in Erdzeit · 8 Live-Kanäle (Bt, Bx, By, Bz, speed, vx GSE, density, temperature).";
  }
  return `99 Features · 120-min-Basis / 360-min-Kontext in Erdzeit · ${quality.rawRowsIn120minWindow}/120 Erdzeit-Minuten · IMF gültig ${percent(quality.imfValidFrac120)}, Plasma gültig ${percent(quality.plasmaValidFrac120)} · gefüllt IMF ${percent(quality.imfFilledFrac120)} / Plasma ${percent(quality.plasmaFilledFrac120)} · Randlücke ${quality.tailGapMinutes ?? 0} min.`;
}

/** Build the tile status for the frozen substorm-onset model. Pure and deterministic. */
export function buildSubstormOnsetStatus(input: SubstormOnsetInput): SubstormOnsetStatus {
  const data = input.data;
  const nowMs = input.nowMs ?? Date.now();
  const issueMs = data ? issueForReference(data.referenceMs) : null;
  const ageMs = data ? nowMs - data.referenceMs : null;
  const dataAgeMinutes =
    ageMs === null ? null : Math.max(0, Math.ceil(ageMs / MINUTE_MS));
  const base: Omit<
    SubstormOnsetStatus,
    "status" | "headline" | "detail" | "probabilities" | "quality" | "inputsText"
  > = {
    issueMs,
    inputsContext: null,
    dataAgeMinutes,
    historyMinutes: ONSET_HISTORY_MINUTES,
    horizons: ONSET_HORIZONS,
    modelNames: ONSET_MODEL_NAMES,
    featureCount: ONSET_FEATURE_COLUMNS.length,
    modelNote: SUBSTORM_ONSET_MODEL_NOTE,
    methodNote: SUBSTORM_ONSET_METHOD_NOTE,
    source: data?.source ?? null,
    fallbackUsed: data?.fallbackUsed ?? false,
  };

  const modelState: OnsetModelLoadState =
    input.modelState ?? (input.models ? "ready" : "loading");
  if (modelState === "error" || (modelState === "ready" && !input.models)) {
    return {
      ...base,
      status: "model_error",
      headline: "Keine Aussage – Modell nicht geladen",
      detail:
        "Die eingefrorenen Modellgewichte (LightGBM/XGBoost für 15/30/60 min) konnten nicht geladen werden. Es wird keine Wahrscheinlichkeit berechnet; bitte Verbindung prüfen und erneut laden.",
      probabilities: null,
      quality: null,
      inputsText:
        "99 Features · 120-min-Basis / 360-min-Kontext in Erdzeit · Modellgewichte unter public/models/substorm-onset/ nicht erreichbar.",
    };
  }
  if (modelState === "loading" || !input.models) {
    return {
      ...base,
      status: "loading",
      headline: "Modell wird geladen …",
      detail:
        "Die sechs eingefrorenen Boosters (LightGBM/XGBoost, je 15/30/60 min) und der Kalibrator werden geladen; die Kachel berechnet danach automatisch die Wahrscheinlichkeiten.",
      probabilities: null,
      quality: null,
      inputsText: "99 Features · 120-min-Basis / 360-min-Kontext in Erdzeit · LightGBM + XGBoost · 6 Booster.",
    };
  }
  if (!data) {
    return {
      ...base,
      status: "data_error",
      headline: "Keine Aussage – Live-Daten nicht verfügbar",
      detail:
        input.dataError ??
        "Es liegen keine nutzbaren SWPC-Rohdaten der aktiven Quelle vor. Es wird keine Wahrscheinlichkeit berechnet.",
      probabilities: null,
      quality: null,
      inputsText: inputsTextFor(null),
    };
  }

  // Stale raw feed: the age check runs before shifting/features, so no probability can leak.
  if (nowMs - data.referenceMs > ONSET_MAX_DATA_AGE_MINUTES * MINUTE_MS) {
    const age = dataAgeMinutes as number;
    return {
      ...base,
      status: "stale",
      headline: "Keine Aussage – SWPC-Daten veraltet",
      detail: `Die jüngste als aktiv markierte SWPC-Beobachtung der Quelle ${data.source} ist ${age} min alt (Grenze ${ONSET_MAX_DATA_AGE_MINUTES} min). Deshalb wird keine Wahrscheinlichkeit berechnet; bitte die Daten aktualisieren.`,
      probabilities: null,
      quality: null,
      inputsText: `Keine Wahrscheinlichkeit bei einem Datenalter über ${ONSET_MAX_DATA_AGE_MINUTES} Minuten · jüngste Rohbeobachtung ${new Date(data.referenceMs).toISOString()} UTC · geprüft ${new Date(nowMs).toISOString()} UTC.`,
    };
  }

  const issue = issueMs as number;
  const shifted = shiftL1RowsToEarth(data.rawRows);
  const featureResult = computeOnsetFeatures(shifted.rows, issue);
  if (!featureResult) {
    const emptyQuality: SubstormOnsetQuality = {
      issueMs: issue,
      lastEarthMinuteMs: null,
      tailGapMinutes: null,
      rawRowsIn120minWindow: 0,
      rawCoverage120: 0,
      imfValidFrac120: Number.NaN,
      plasmaValidFrac120: Number.NaN,
      imfFilledFrac120: Number.NaN,
      plasmaFilledFrac120: Number.NaN,
      newellCov120: Number.NaN,
      vbsCov120: Number.NaN,
    };
    return {
      ...base,
      status: "incomplete",
      headline: "Keine Aussage – Eingaben unvollständig",
      detail: `Keine Aussage – Eingaben unvollständig: Nach der kausalen L1-Verschiebung liegen im Fenster [${ONSET_HISTORY_MINUTES} min vor der Ausgabezeit, Ausgabezeit) keine Erdzeit-Minuten vor. Geprüft wurden ${data.rawRows.length} Rohzeilen, ${shifted.meta.rowsDroppedMissingSpeed} ohne Geschwindigkeit, ${shifted.meta.rowsDroppedSpeedOutOfRange} mit Geschwindigkeit außerhalb 150–2200 km/s, ${shifted.meta.rowsDroppedLagTooLong} mit Lag > 180 min.`,
      probabilities: null,
      quality: emptyQuality,
      inputsText: inputsTextFor(emptyQuality),
    };
  }

  const inputsContext = extractOnsetInputContext(featureResult.features);
  const quality = qualityFromFeatures(featureResult.quality);
  const coverageOk =
    Number.isFinite(quality.rawCoverage120) &&
    quality.rawCoverage120 >= ONSET_MIN_COVERAGE &&
    Number.isFinite(quality.imfValidFrac120) &&
    quality.imfValidFrac120 >= ONSET_MIN_COVERAGE &&
    Number.isFinite(quality.plasmaValidFrac120) &&
    quality.plasmaValidFrac120 >= ONSET_MIN_COVERAGE;
  if (!coverageOk) {
    return {
      ...base,
      status: "incomplete",
      headline: "Keine Aussage – Eingaben unvollständig",
      detail: incompleteDetail(quality),
      probabilities: null,
      quality,
      inputsContext,
      inputsText: inputsTextFor(quality),
    };
  }

  const probabilities = predictOnsetModels(input.models, featureResult.features);
  return {
    ...base,
    inputsContext,
    status: "ok",
    headline: "Wahrscheinlichkeiten für 15/30/60 min",
    detail: `Berechnet für Ausgabezeit ${new Date(issue).toISOString()} UTC (Erdzeit) aus 99 Features; jüngste Erdzeit-Minute ${new Date(quality.lastEarthMinuteMs as number).toISOString()} UTC, Randlücke ${quality.tailGapMinutes} min.`,
    probabilities,
    quality,
    inputsText: inputsTextFor(quality),
  };
}

/** Convenience list for tests/UI: model name label and horizon probabilities. */
export function substormOnsetProbabilities(
  status: SubstormOnsetStatus,
): Array<{
  model: OnsetModelName;
  horizon: (typeof ONSET_HORIZONS)[number];
  raw: number;
  probability: number;
  thresholds: Readonly<Record<string, number>>;
}> {
  if (!status.probabilities) return [];
  const rows: Array<{
    model: OnsetModelName;
    horizon: (typeof ONSET_HORIZONS)[number];
    raw: number;
    probability: number;
    thresholds: Readonly<Record<string, number>>;
  }> = [];
  for (const model of ONSET_MODEL_NAMES) {
    for (const horizon of ONSET_HORIZONS) {
      const cell = status.probabilities[model][horizon];
      rows.push({
        model,
        horizon,
        raw: cell.raw,
        probability: cell.probability,
        thresholds: cell.thresholds,
      });
    }
  }
  return rows;
}

/* -------------------------------------------------------------------------- */
/* Model loading (cached per page load, retried after an error)                */
/* -------------------------------------------------------------------------- */

let modelsPromise: Promise<OnsetModelSet> | null = null;

/** Fetch and parse the manifest and six boosters once; a failed load can be retried. */
export function loadOnsetModels(baseUrl: string): Promise<OnsetModelSet> {
  if (!modelsPromise) {
    modelsPromise = loadSubstormOnsetModels(baseUrl).catch((error: unknown) => {
      modelsPromise = null;
      throw error;
    });
  }
  return modelsPromise;
}

export type { OnsetFeatureQuality, OnsetInputContext, OnsetRawRow } from "./substorm-onset-features.ts";
export type { OnsetModelPredictions, OnsetModelSet } from "./substorm-onset-models.ts";
export { ONSET_HORIZONS, ONSET_MODEL_NAMES, ONSET_FEATURE_COLUMNS } from "./substorm-onset-features.ts";
export { ONSET_MODEL_LABELS, loadSubstormOnsetModels, predictOnsetModels } from "./substorm-onset-models.ts";
