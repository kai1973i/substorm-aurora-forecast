/**
 * Append the current live probabilistic forecast to a JSONL log.
 *
 * Used by .github/workflows/live-check.yml (scheduled every 15 minutes) to
 * record what the live app predicted before the outcome is known. The log is
 * kept on the dedicated orphan branch `live-log` (file live_predictions.jsonl),
 * not on main, so frequent commits do not trigger the Pages deploy.
 *
 * One line per new 5-minute L1 solar-wind bin (no duplicates):
 *   {
 *     "bin": "2026-12-18T22:40:00.000Z",  // L1 bin time (UTC), key
 *     "loggedAt": "...",                  // time the forecast was fetched
 *     "p": 0.013,                         // P(onset within 60 min after arrival)
 *     "percent": 1.3,
 *     "bz": -0.54, "v": 371.9, "n": 13.31,
 *     "delayMinutes": 78,                 // estimated L1 -> Earth travel time
 *     "modelVersion": "1.0.0"
 *   }
 *
 * The forecast is computed by the same function as the app: getLiveForecast
 * in src/lib/live.ts (including the probabilistic model in
 * src/lib/probabilistic-model.json).
 *
 * Run:
 *   node --experimental-strip-types scripts/live-forecast-log.mts \
 *     [--file live_predictions.jsonl]
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { getLiveForecast } from "../src/lib/live.ts";
import { PROB_MODEL } from "../src/lib/probabilistic.ts";

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const FILE = arg("file", "live_predictions.jsonl");
const RETRIES = 3;

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  let forecast = null;
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= RETRIES; attempt++) {
    try {
      forecast = await getLiveForecast(true);
      if (forecast.probability && forecast.current) break;
      lastError = new Error(
        forecast.probabilityError ?? "Keine vollständigen Solarwind-Werte verfügbar.",
      );
      forecast = null;
    } catch (e) {
      lastError = e;
    }
    if (attempt < RETRIES) await sleep(15_000);
  }
  if (!forecast || !forecast.probability || !forecast.current) {
    console.warn(
      "Keine Vorhersage aufgezeichnet:",
      lastError instanceof Error ? lastError.message : String(lastError),
    );
    return;
  }

  const bin = forecast.source.magLatest;
  const record = {
    bin,
    loggedAt: forecast.fetchedAt,
    p: +forecast.probability.probability.toFixed(6),
    percent: forecast.probability.percent,
    bz: forecast.current.bz,
    v: forecast.current.v,
    n: forecast.current.n,
    delayMinutes: forecast.delayMinutes,
    modelVersion: PROB_MODEL.version,
  };

  let lines: string[] = [];
  if (existsSync(FILE)) {
    lines = readFileSync(FILE, "utf8").split(/\r?\n/).filter((l) => l.trim() !== "");
  }
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const line of lines) {
    try {
      const obj = JSON.parse(line) as { bin?: string };
      if (typeof obj.bin === "string") {
        if (seen.has(obj.bin)) continue;
        seen.add(obj.bin);
      }
      kept.push(JSON.stringify(obj));
    } catch {
      // Drop broken lines so the log stays machine-readable.
    }
  }
  if (seen.has(bin)) {
    console.log(`Bin ${bin} ist bereits protokolliert (${kept.length} Einträge).`);
    return;
  }
  kept.push(JSON.stringify(record));
  mkdirSync(dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp`;
  writeFileSync(tmp, kept.join("\n") + "\n");
  renameSync(tmp, FILE);
  console.log(
    `Aufgezeichnet: ${bin} p=${record.percent} % (${kept.length} Einträge in ${FILE}).`,
  );
}

main().catch((e) => {
  console.error("Log-Skript fehlgeschlagen:", e);
  process.exit(1);
});
