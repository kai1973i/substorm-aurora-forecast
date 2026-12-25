/**
 * Compact archive of actually issued Onset forecasts.
 *
 * The scheduled GitHub Actions workflow `.github/workflows/onset-check.yml` computes the
 * same six probabilities as the tile every ~15 minutes and appends one compact record to
 * `onset_history.json` on the orphan branch `onset-log` (retained for about 32 days). The
 * web app reads that public file and clearly labels it as archived issued forecasts, in
 * contrast to the retrospective 24 h calculation from current SWPC raw data.
 *
 * A record contains only derived values: issue time, status, active source, data age,
 * quality gates and the six calibrated probabilities plus five compact input values.
 * It contains no SuperMAG data and no raw SWPC rows.
 */
import type { OnsetHorizon, OnsetModelName } from "./substorm-onset-features.ts";
import type { SubstormOnsetStatus } from "./substorm-onset.ts";

export const ONSET_ARCHIVE_SCHEMA = "onset-archive/1";
export const ONSET_ARCHIVE_RETAIN_DAYS = 32;
export const ONSET_ARCHIVE_MAX_RECORDS = 4200;
export const ONSET_ARCHIVE_STEP_MINUTES = 15;
export const ONSET_ARCHIVE_DEFAULT_URL =
  "https://raw.githubusercontent.com/kai1973i/substorm-aurora-forecast/onset-log/onset_history.json";

export const ONSET_ARCHIVE_SERIES: ReadonlyArray<{
  model: OnsetModelName;
  horizon: OnsetHorizon;
}> = [
  { model: "lightgbm", horizon: 15 },
  { model: "lightgbm", horizon: 30 },
  { model: "lightgbm", horizon: 60 },
  { model: "xgboost", horizon: 15 },
  { model: "xgboost", horizon: 30 },
  { model: "xgboost", horizon: 60 },
];

export type OnsetArchiveStatusKind =
  | "ok"
  | "stale"
  | "incomplete"
  | "data_error"
  | "model_error";

const ARCHIVE_STATUSES = new Set<string>([
  "ok",
  "stale",
  "incomplete",
  "data_error",
  "model_error",
]);

export type OnsetArchiveQualityTuple = [
  number | null,
  number | null,
  number | null,
  number | null,
];

export type OnsetArchiveInputTuple = [
  number | null,
  number | null,
  number | null,
  number | null,
  number | null,
];

export interface OnsetArchiveRecord {
  /** Issue time (UTC ISO string, whole minute). */
  t: string;
  /** Result status at issue time. */
  s: OnsetArchiveStatusKind;
  /** Active SWPC source ("SOLAR1" or "ACE"); null if unavailable. */
  src: string | null;
  /** Data age of the newest observation at issue time, minutes rounded up. */
  age: number | null;
  /** [rawCoverage120, imfValidFrac120, plasmaValidFrac120, tailGapMinutes]. */
  q: OnsetArchiveQualityTuple;
  /**
   * Six calibrated probabilities in ONSET_ARCHIVE_SERIES order, or null when no
   * probability was issued. Never zeros for missing values.
   */
  p: (number | null)[] | null;
  /** Optional inputs: [bt_last, bz_gsm_last, vx_last, density_last, newell_int_60]. */
  x?: OnsetArchiveInputTuple | null;
}

export interface OnsetArchive {
  schema: string;
  updatedAt: string | null;
  retainedDays: number;
  records: OnsetArchiveRecord[];
}

export interface OnsetArchiveFetchResult {
  archive: OnsetArchive | null;
  error: string | null;
  /** True for HTTP 404 (the orphan branch/file does not exist yet). */
  unavailable: boolean;
}

export interface OnsetArchiveState {
  archive: OnsetArchive | null;
  loading: boolean;
  error: string | null;
  unavailable: boolean;
}

export interface AppendOnsetArchiveResult {
  archive: OnsetArchive;
  changed: boolean;
  added: boolean;
  replaced: boolean;
}

function roundOrNull(value: number | null | undefined, digits: number): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** Build one archive record from the live tile status. Pure. */
export function buildOnsetArchiveRecord(
  status: SubstormOnsetStatus,
  nowMs: number,
): OnsetArchiveRecord {
  const issueMs = status.issueMs ?? Math.floor(nowMs / 60_000) * 60_000;
  const s: OnsetArchiveStatusKind =
    status.status === "loading" || status.status === "ok"
      ? status.status === "ok"
        ? "ok"
        : "data_error"
      : status.status;
  const q: OnsetArchiveQualityTuple = status.quality
    ? [
        roundOrNull(status.quality.rawCoverage120, 4),
        roundOrNull(status.quality.imfValidFrac120, 4),
        roundOrNull(status.quality.plasmaValidFrac120, 4),
        roundOrNull(status.quality.tailGapMinutes, 1),
      ]
    : [null, null, null, null];
  let p: (number | null)[] | null = null;
  if (s === "ok" && status.probabilities) {
    p = ONSET_ARCHIVE_SERIES.map(({ model, horizon }) =>
      roundOrNull(status.probabilities![model][horizon].probability, 6),
    );
  }
  let x: OnsetArchiveInputTuple | null = null;
  if (status.inputsContext) {
    x = [
      roundOrNull(status.inputsContext.btLast, 2),
      roundOrNull(status.inputsContext.bzLast, 2),
      roundOrNull(status.inputsContext.vxLast, 1),
      roundOrNull(status.inputsContext.densityLast, 2),
      roundOrNull(status.inputsContext.newell60, 0),
    ];
  }
  return {
    t: new Date(issueMs).toISOString(),
    s,
    src: status.source,
    age: status.dataAgeMinutes,
    q,
    p,
    x,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readNullableNumbers(
  value: unknown,
  length: number,
  context: string,
): (number | null)[] {
  if (!Array.isArray(value) || value.length !== length) {
    throw new Error(`${context}: erwartet ${length} Werte.`);
  }
  return value.map((item, index) => {
    if (item === null) return null;
    if (typeof item === "number" && Number.isFinite(item)) return item;
    throw new Error(`${context}: Wert ${index} ist weder Zahl noch null.`);
  });
}

/** Parse and validate an archive JSON text or object. Throws on structural errors. */
export function parseOnsetArchive(input: unknown): OnsetArchive {
  let raw: unknown = input;
  if (typeof input === "string") {
    try {
      raw = JSON.parse(input);
    } catch {
      throw new Error("Archiv ist kein gültiges JSON.");
    }
  }
  if (!isRecord(raw)) throw new Error("Archiv ist kein JSON-Objekt.");
  if (raw.schema !== ONSET_ARCHIVE_SCHEMA) {
    throw new Error(`Archivschema ${String(raw.schema)} wird nicht unterstützt.`);
  }
  if (!Array.isArray(raw.records)) throw new Error("Archiv enthält keine Datensatzliste.");
  const records: OnsetArchiveRecord[] = [];
  for (let i = 0; i < raw.records.length; i++) {
    const item = raw.records[i];
    const context = `Archivdatensatz ${i}`;
    if (!isRecord(item)) throw new Error(`${context} ist kein Objekt.`);
    if (typeof item.t !== "string" || !Number.isFinite(Date.parse(item.t))) {
      throw new Error(`${context}: Zeitstempel fehlt oder ist ungültig.`);
    }
    const t = new Date(Date.parse(item.t)).toISOString();
    if (typeof item.s !== "string" || !ARCHIVE_STATUSES.has(item.s)) {
      throw new Error(`${context}: Status ungültig.`);
    }
    const s = item.s as OnsetArchiveStatusKind;
    if (item.src !== null && item.src !== undefined && typeof item.src !== "string") {
      throw new Error(`${context}: Quelle ungültig.`);
    }
    const src = typeof item.src === "string" ? item.src : null;
    if (
      item.age !== null &&
      item.age !== undefined &&
      (typeof item.age !== "number" || !Number.isFinite(item.age))
    ) {
      throw new Error(`${context}: Datenalter ungültig.`);
    }
    const age = typeof item.age === "number" ? item.age : null;
    const q: OnsetArchiveQualityTuple =
      item.q === null || item.q === undefined
        ? [null, null, null, null]
        : (readNullableNumbers(item.q, 4, `${context}.q`) as OnsetArchiveQualityTuple);
    let p: (number | null)[] | null = null;
    if (item.p !== null && item.p !== undefined) {
      const values = readNullableNumbers(item.p, ONSET_ARCHIVE_SERIES.length, `${context}.p`);
      for (let k = 0; k < values.length; k++) {
        const v = values[k];
        if (v !== null && (v < 0 || v > 1)) {
          throw new Error(`${context}: Wahrscheinlichkeit außerhalb [0, 1].`);
        }
      }
      p = s === "ok" ? values : null;
    }
    let x: OnsetArchiveInputTuple | null = null;
    if (item.x !== null && item.x !== undefined) {
      x = readNullableNumbers(item.x, 5, `${context}.x`) as OnsetArchiveInputTuple;
    }
    records.push({ t, s, src, age, q, p, x });
  }
  records.sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
  return {
    schema: ONSET_ARCHIVE_SCHEMA,
    updatedAt:
      typeof raw.updatedAt === "string" && Number.isFinite(Date.parse(raw.updatedAt))
        ? raw.updatedAt
        : null,
    retainedDays:
      typeof raw.retainedDays === "number" && Number.isFinite(raw.retainedDays)
        ? raw.retainedDays
        : ONSET_ARCHIVE_RETAIN_DAYS,
    records,
  };
}

export function emptyOnsetArchive(): OnsetArchive {
  return {
    schema: ONSET_ARCHIVE_SCHEMA,
    updatedAt: null,
    retainedDays: ONSET_ARCHIVE_RETAIN_DAYS,
    records: [],
  };
}

/**
 * Insert one record, deduplicate by issue minute, prune old records and keep a hard size
 * cap. The first valid ("ok") forecast for an issue time is kept; a non-ok record is
 * replaced if a valid forecast for the same issue time arrives later. Pure.
 */
export function appendOnsetArchive(
  existing: OnsetArchive,
  record: OnsetArchiveRecord,
  options: { nowMs: number; retainDays?: number },
): AppendOnsetArchiveResult {
  const retainDays = options.retainDays ?? existing.retainedDays ?? ONSET_ARCHIVE_RETAIN_DAYS;
  const records = existing.records.map((r) => ({ ...r }));
  let added = false;
  let replaced = false;
  let changed = false;
  const index = records.findIndex((r) => r.t === record.t);
  if (index >= 0) {
    const current = records[index];
    if (record.s === "ok" && current.s !== "ok" && record.p !== null) {
      records[index] = { ...record };
      replaced = true;
      changed = true;
    }
  } else {
    records.push({ ...record });
    added = true;
    changed = true;
  }
  const cutoff = options.nowMs - retainDays * 86_400_000;
  let pruned = records.filter((r) => Date.parse(r.t) >= cutoff);
  if (pruned.length !== records.length) changed = true;
  if (pruned.length > ONSET_ARCHIVE_MAX_RECORDS) {
    pruned = pruned.slice(pruned.length - ONSET_ARCHIVE_MAX_RECORDS);
    changed = true;
  }
  pruned.sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
  if (!changed) {
    return { archive: existing, changed: false, added: false, replaced: false };
  }
  return {
    archive: {
      schema: ONSET_ARCHIVE_SCHEMA,
      updatedAt: new Date(options.nowMs).toISOString(),
      retainedDays: retainDays,
      records: pruned,
    },
    changed: true,
    added,
    replaced,
  };
}

export function serializeOnsetArchive(archive: OnsetArchive): string {
  return `${JSON.stringify(archive)}\n`;
}

/** Fetch and parse the public archive file; 404 means the archive has not started yet. */
export async function fetchOnsetArchive(
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<OnsetArchiveFetchResult> {
  try {
    const response = await fetchImpl(url, {
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
    if (response.status === 404) {
      return { archive: null, error: null, unavailable: true };
    }
    if (!response.ok) {
      return {
        archive: null,
        error: `Archiv nicht erreichbar (HTTP ${response.status}).`,
        unavailable: false,
      };
    }
    const archive = parseOnsetArchive(await response.text());
    return { archive, error: null, unavailable: false };
  } catch (error) {
    return {
      archive: null,
      error:
        error instanceof Error && error.name === "TimeoutError"
          ? "Archiv nicht erreichbar (Zeitüberschreitung)."
          : error instanceof Error
            ? `Archiv nicht erreichbar: ${error.message}`
            : "Archiv nicht erreichbar.",
      unavailable: false,
    };
  }
}
