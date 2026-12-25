/**
 * Evaluate the archived Onset forecasts against OMNI AL onsets (delayed).
 *
 * Input archive: `onset_history.json` from the orphan branch `onset-log` (written by
 * scripts/onset-forecast-log.mts). OMNI data: NASA CDAWeb HAPI OMNI_HRO_1MIN AL_INDEX,
 * downloaded per year and cached in --cache (or read from --omni-dir). Onsets use the
 * Newell & Gjerloev (2011) criteria. The label for horizon H is 1 if an AL onset lies in
 * [t, t + H) of the Earth issue time t.
 *
 * Output: `public/data/onset-verification.json` with 7-day, 30-day and all-time metrics,
 * detected onset markers and a clear status when OMNI does not yet cover the archive.
 * Network/OMNI errors are written as status `omni_unavailable` (the workflow keeps the
 * previous verification file intact only if the script itself cannot write).
 *
 * Run:
 *   node --experimental-strip-types scripts/evaluate-onset-log.mts \
 *     [--archive onset_history.json] [--cache /tmp/omni-onset-log] \
 *     [--out public/data/onset-verification.json]
 *     [--models public/models/substorm-onset/live_models.json] [--omni-dir DIR]
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  emptyOnsetArchive,
  parseOnsetArchive,
  type OnsetArchive,
} from "../src/lib/substorm-onset-archive.ts";
import {
  emptyOnsetVerification,
  evaluateOnsetArchive,
  findAlOnsets,
  ONSET_VERIFICATION_SCHEMA,
  type OnsetVerification,
  type OnsetVerificationThresholds,
} from "../src/lib/substorm-onset-verification.ts";

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const ARCHIVE_FILE = arg("archive", "onset_history.json");
const OUT = arg("out", "public/data/onset-verification.json");
const CACHE_DIR = arg("cache", "/tmp/omni-onset-log");
const OMNI_DIR = arg("omni-dir", "");
const MODEL_FILE = arg("models", "public/models/substorm-onset/live_models.json");

interface ManifestLike {
  models: Record<
    string,
    { horizons: Record<string, { thresholds?: Record<string, number> }> }
  >;
}

function readThresholds(): OnsetVerificationThresholds {
  const manifest = JSON.parse(readFileSync(MODEL_FILE, "utf8")) as ManifestLike;
  const out = { lightgbm: {}, xgboost: {} } as OnsetVerificationThresholds;
  for (const model of ["lightgbm", "xgboost"] as const) {
    for (const horizon of ["15", "30", "60"] as const) {
      const thresholds = manifest.models?.[model]?.horizons?.[horizon]?.thresholds;
      const value = thresholds?.alarm_budget_5pct;
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new Error(`Schwelle alarm_budget_5pct fehlt für ${model}/${horizon}.`);
      }
      out[model][Number(horizon) as 15 | 30 | 60] = value;
    }
  }
  return out;
}

async function ensureAlFile(year: number): Promise<string> {
  const name = `al1m_${year}.csv`;
  if (OMNI_DIR) {
    const path = join(OMNI_DIR, name);
    if (existsSync(path)) return path;
    throw new Error(`AL-Datei fehlt: ${path}`);
  }
  const path = join(CACHE_DIR, name);
  if (existsSync(path) && statSync(path).size > 1000) return path;
  const url =
    `https://cdaweb.gsfc.nasa.gov/hapi/data?id=OMNI_HRO_1MIN` +
    `&time.min=${year}-01-01T00:00:00Z&time.max=${year}-12-31T23:59:00Z` +
    `&parameters=AL_INDEX`;
  console.log(`Lade OMNI_HRO_1MIN AL ${year} ...`);
  const res = await fetch(url, { signal: AbortSignal.timeout(240_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} für ${url}`);
  const text = await res.text();
  if (!text.includes(`${year}-`)) throw new Error(`Unerwartete OMNI-Antwort für ${year}`);
  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(path, text);
  return path;
}

function readAlCsv(path: string): { times: number[]; al: number[] } {
  const lines = readFileSync(path, "utf8").trim().split(/\r?\n/);
  const times: number[] = [];
  const al: number[] = [];
  for (const line of lines) {
    const parts = line.split(",");
    const t = Date.parse(parts[0]);
    if (!Number.isFinite(t)) continue;
    const raw = parts[1];
    const value = raw === "" || raw === undefined ? NaN : Number(raw);
    const valid = Number.isFinite(value) && value !== 99999 && Math.abs(value) < 9999;
    times.push(t);
    al.push(valid ? value : NaN);
  }
  return { times, al };
}

function describeArchive(archive: OnsetArchive): {
  records: number;
  okRecords: number;
  firstIssue: string | null;
  lastIssue: string | null;
} {
  const ok = archive.records.filter((r) => r.s === "ok" && r.p !== null);
  return {
    records: archive.records.length,
    okRecords: ok.length,
    firstIssue: ok.length > 0 ? ok[0].t : null,
    lastIssue: ok.length > 0 ? ok[ok.length - 1].t : null,
  };
}

function writeOut(verification: OnsetVerification): void {
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(verification, null, 2)}\n`);
}

async function main(): Promise<void> {
  const generatedAt = new Date().toISOString();
  let archive = emptyOnsetArchive();
  if (existsSync(ARCHIVE_FILE) && statSync(ARCHIVE_FILE).size > 0) {
    archive = parseOnsetArchive(readFileSync(ARCHIVE_FILE, "utf8"));
  }
  const archiveInfo = describeArchive(archive);
  if (archiveInfo.okRecords === 0) {
    const out = emptyOnsetVerification({
      generatedAt,
      status: "no_archive",
      description:
        "Operative Prüfung der archivierten Onset-Wahrscheinlichkeiten gegen AL-Onsets (OMNI 1-min, Newell & Gjerloev 2011). Das Archiv enthält noch keine gültige Ausgabe; der 15-Minuten-Workflow muss zuerst laufen.",
      error: null,
    });
    out.schema = ONSET_VERIFICATION_SCHEMA;
    out.archive = archiveInfo;
    writeOut(out);
    console.log(`Archiv leer (${archiveInfo.records} Einträge); geschrieben: ${OUT}`);
    return;
  }

  const thresholds = readThresholds();
  const ok = archive.records.filter((r) => r.s === "ok" && r.p !== null);
  const firstMs = Date.parse(ok[0].t);
  const lastMs = Date.parse(ok[ok.length - 1].t) + (60 + 30) * 60_000;
  const minYear = new Date(firstMs).getUTCFullYear();
  const maxYear = new Date(lastMs).getUTCFullYear();
  const years: number[] = [];
  for (let year = minYear; year <= maxYear; year++) years.push(year);

  try {
    const times: number[] = [];
    const values: number[] = [];
    for (const year of years) {
      const path = await ensureAlFile(year);
      const parsed = readAlCsv(path);
      // Element-wise copy: a year of 1-minute values (~525k) exceeds the argument limit
      // of push(...array).
      for (const t of parsed.times) times.push(t);
      for (const value of parsed.al) values.push(value);
    }
    // Sort by time; duplicates cannot occur across distinct year files.
    const order = times.map((t, i) => i).sort((a, b) => times[a] - times[b]);
    const sortedTimes = order.map((i) => times[i]);
    const sortedAl = order.map((i) => values[i]);
    const onsets = findAlOnsets(sortedTimes, sortedAl);
    const verification = evaluateOnsetArchive({
      records: archive.records,
      alTimesMs: sortedTimes,
      onsetsMs: onsets,
      thresholds,
      generatedAt,
      alYears: years,
    });
    writeOut(verification);
    console.log(
      `geschrieben: ${OUT} (status=${verification.status}, erfasst=${JSON.stringify(
        verification.counts.evaluatedByHorizon,
      )}, AL-Onsets=${verification.counts.observedOnsets})`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const out = emptyOnsetVerification({
      generatedAt,
      status: "omni_unavailable",
      description:
        "Operative Prüfung der archivierten Onset-Wahrscheinlichkeiten gegen AL-Onsets (OMNI 1-min, Newell & Gjerloev 2011). Die OMNI-Daten konnten in diesem Lauf nicht geladen werden; die vorherige Prüfdatei bleibt sonst unverändert.",
      error: message,
    });
    out.archive = archiveInfo;
    writeOut(out);
    console.warn(`OMNI nicht verfügbar: ${message}; Statusdatei geschrieben: ${OUT}`);
  }
}

main().catch((error) => {
  console.error("Auswertung fehlgeschlagen:", error);
  process.exit(1);
});
