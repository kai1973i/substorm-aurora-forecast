/**
 * Append one issued Onset forecast to the compact archive file.
 *
 * Used by `.github/workflows/onset-check.yml` (scheduled every ~15 minutes) to record
 * what the live app issued before the outcome is known. The archive lives on the orphan
 * branch `onset-log` (file `onset_history.json`), separate from main, so frequent commits
 * do not trigger a Pages deploy. The web app reads that public file.
 *
 * The computation is identical to the tile: same SWPC raw payloads, same source policy,
 * same frozen models and calibration, same 15-minute data-age limit. Status records without
 * a valid forecast are stored too (with null probabilities) for gaps and monitoring.
 *
 * Run:
 *   node --experimental-strip-types scripts/onset-forecast-log.mts \
 *     [--file onset_history.json] [--retain-days 32]
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { getLiveForecast } from "../src/lib/live.ts";
import {
  parseOnsetManifest,
  parseOnsetModelBundle,
  type OnsetModelSet,
} from "../src/lib/substorm-onset-models.ts";
import {
  buildSubstormOnsetStatus,
  type SubstormOnsetStatus,
} from "../src/lib/substorm-onset.ts";
import {
  appendOnsetArchive,
  buildOnsetArchiveRecord,
  emptyOnsetArchive,
  parseOnsetArchive,
  serializeOnsetArchive,
  ONSET_ARCHIVE_RETAIN_DAYS,
} from "../src/lib/substorm-onset-archive.ts";

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const FILE = arg("file", "onset_history.json");
const RETAIN_DAYS = Number(arg("retain-days", String(ONSET_ARCHIVE_RETAIN_DAYS)));
const RETRIES = 3;
const MODEL_DIR = new URL("../public/models/substorm-onset/", import.meta.url);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function loadModels(): OnsetModelSet {
  const manifestText = readFileSync(new URL("live_models.json", MODEL_DIR), "utf8");
  const manifest = parseOnsetManifest(manifestText);
  const texts = new Map<string, string>();
  for (const modelName of ["lightgbm", "xgboost"] as const) {
    for (const horizon of [15, 30, 60] as const) {
      const file = manifest.models[modelName].horizons[String(horizon)].model_file;
      if (!texts.has(file)) {
        texts.set(file, readFileSync(new URL(file, MODEL_DIR), "utf8"));
      }
    }
  }
  return parseOnsetModelBundle(manifestText, texts);
}

async function main(): Promise<void> {
  if (!Number.isFinite(RETAIN_DAYS) || RETAIN_DAYS <= 0) {
    throw new Error(`Ungültige Aufbewahrungsdauer: ${RETAIN_DAYS}`);
  }
  const models = loadModels();
  let status: SubstormOnsetStatus | null = null;
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= RETRIES; attempt++) {
    try {
      const forecast = await getLiveForecast(true);
      const nowMs = Date.now();
      status = buildSubstormOnsetStatus({
        data: forecast.onset.data,
        dataError: forecast.onset.error,
        models,
        modelState: "ready",
        nowMs,
      });
      break;
    } catch (error) {
      lastError = error;
    }
    if (attempt < RETRIES) await sleep(15_000);
  }
  const nowMs = Date.now();
  if (!status) {
    // Record a data error so outages show up as gaps/monitoring events, not as silence.
    status = buildSubstormOnsetStatus({
      data: null,
      dataError:
        lastError instanceof Error
          ? `SWPC-Abruf fehlgeschlagen: ${lastError.message}`
          : "SWPC-Abruf fehlgeschlagen.",
      models,
      modelState: "ready",
      nowMs,
    });
  }

  const record = buildOnsetArchiveRecord(status, nowMs);
  const existing = existsSync(FILE)
    ? parseOnsetArchive(readFileSync(FILE, "utf8"))
    : emptyOnsetArchive();
  const result = appendOnsetArchive(existing, record, { nowMs, retainDays: RETAIN_DAYS });
  if (!result.changed) {
    console.log(
      `Keine neue Ausgabe (${record.t}, Status ${record.s}, bereits vorhanden; ${existing.records.length} Einträge).`,
    );
    return;
  }
  mkdirSync(dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp`;
  writeFileSync(tmp, serializeOnsetArchive(result.archive));
  renameSync(tmp, FILE);
  const detail =
    record.s === "ok" && record.p
      ? `p=[${record.p.map((v) => (v === null ? "–" : (v * 100).toFixed(1) + " %")).join(", ")}]`
      : `Status ${record.s}`;
  console.log(
    `Aufgezeichnet: ${record.t} ${detail} (${result.archive.records.length} Einträge in ${FILE}).`,
  );
}

main().catch((error) => {
  console.error("Onset-Archiv-Skript fehlgeschlagen:", error);
  process.exit(1);
});
