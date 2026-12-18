export type ForecastOutcome = "onset" | "none" | "uncertain" | null;

export interface ForecastHistoryEntry {
  id: string;
  forecastedAt: string;
  windowStart: string;
  windowEnd: string;
  probability: number;
  outcome: ForecastOutcome;
  recordedAt: string | null;
}

export interface ForecastHistoryInput {
  forecastedAt: string;
  windowStart: string;
  windowEnd: string;
  probability: number;
}

export interface CalibrationBin {
  from: number;
  to: number;
  count: number;
  meanProbability: number;
  observedRate: number;
  observedLower95: number;
  observedUpper95: number;
}

export const FORECAST_HISTORY_KEY = "substorm-forecast-history-v1";
export const MAX_HISTORY_ENTRIES = 500;
const WINDOW_BUCKET_MS = 5 * 60_000;

function isEntry(value: unknown): value is ForecastHistoryEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.id === "string" &&
    typeof entry.forecastedAt === "string" &&
    typeof entry.windowStart === "string" &&
    typeof entry.windowEnd === "string" &&
    typeof entry.probability === "number" &&
    Number.isFinite(entry.probability) &&
    entry.probability >= 0 &&
    entry.probability <= 1 &&
    (entry.outcome === null ||
      entry.outcome === "onset" ||
      entry.outcome === "none" ||
      entry.outcome === "uncertain") &&
    (entry.recordedAt === null || typeof entry.recordedAt === "string")
  );
}

export function readForecastHistory(storage: Storage): ForecastHistoryEntry[] {
  const serialized = storage.getItem(FORECAST_HISTORY_KEY);
  if (serialized === null) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    throw new Error("Der lokale Prognoseverlauf ist beschädigt und konnte nicht gelesen werden.");
  }
  if (!Array.isArray(parsed) || !parsed.every(isEntry)) {
    throw new Error("Der lokale Prognoseverlauf hat ein ungültiges Format.");
  }
  return parsed.sort(
    (a, b) => Date.parse(b.forecastedAt) - Date.parse(a.forecastedAt),
  );
}

export function recordForecast(
  storage: Storage,
  input: ForecastHistoryInput,
): ForecastHistoryEntry[] {
  const forecastedAt = Date.parse(input.forecastedAt);
  const start = Date.parse(input.windowStart);
  const end = Date.parse(input.windowEnd);
  if (
    !Number.isFinite(forecastedAt) ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    end <= start ||
    !Number.isFinite(input.probability) ||
    input.probability < 0 ||
    input.probability > 1
  ) {
    throw new Error("Ungültige Prognosedaten für den lokalen Verlauf.");
  }

  const entries = readForecastHistory(storage);
  const bucket = Math.floor(start / WINDOW_BUCKET_MS) * WINDOW_BUCKET_MS;
  const id = String(bucket);
  const existing = entries.find((entry) => entry.id === id);
  const nextEntry: ForecastHistoryEntry =
    existing?.outcome !== null && existing !== undefined
      ? existing
      : {
          id,
          forecastedAt: input.forecastedAt,
          windowStart: input.windowStart,
          windowEnd: input.windowEnd,
          probability: input.probability,
          outcome: null,
          recordedAt: null,
        };
  const updated = [
    nextEntry,
    ...entries.filter((entry) => entry.id !== id),
  ]
    .sort((a, b) => Date.parse(b.forecastedAt) - Date.parse(a.forecastedAt))
    .slice(0, MAX_HISTORY_ENTRIES);
  storage.setItem(FORECAST_HISTORY_KEY, JSON.stringify(updated));
  return updated;
}

export function recordForecastOutcome(
  storage: Storage,
  id: string,
  outcome: Exclude<ForecastOutcome, null>,
  recordedAt = new Date().toISOString(),
): ForecastHistoryEntry[] {
  const entries = readForecastHistory(storage);
  if (!entries.some((entry) => entry.id === id)) {
    throw new Error("Der Prognoseeintrag ist im lokalen Verlauf nicht vorhanden.");
  }
  const updated = entries.map((entry) =>
    entry.id === id ? { ...entry, outcome, recordedAt } : entry,
  );
  storage.setItem(FORECAST_HISTORY_KEY, JSON.stringify(updated));
  return updated;
}

export function clearForecastHistory(storage: Storage): void {
  storage.removeItem(FORECAST_HISTORY_KEY);
}

export function calculateCalibration(
  entries: ForecastHistoryEntry[],
): { brier: number | null; bins: CalibrationBin[]; labeledCount: number } {
  const labeled = entries.filter(
    (entry) => entry.outcome === "onset" || entry.outcome === "none",
  );
  if (labeled.length === 0) return { brier: null, bins: [], labeledCount: 0 };

  const buckets = Array.from({ length: 10 }, () => ({
    probability: 0,
    observed: 0,
    count: 0,
  }));
  let brier = 0;
  for (const entry of labeled) {
    const observed = entry.outcome === "onset" ? 1 : 0;
    brier += (entry.probability - observed) ** 2;
    const idx = Math.min(9, Math.floor(entry.probability * 10));
    buckets[idx].probability += entry.probability;
    buckets[idx].observed += observed;
    buckets[idx].count++;
  }
  const bins = buckets.flatMap((bucket, idx) => {
    if (!bucket.count) return [];
    const observedRate = bucket.observed / bucket.count;
    const z = 1.96;
    const z2 = z * z;
    const denominator = 1 + z2 / bucket.count;
    const center = (observedRate + z2 / (2 * bucket.count)) / denominator;
    const halfWidth =
      (z *
        Math.sqrt(
          (observedRate * (1 - observedRate)) / bucket.count +
            z2 / (4 * bucket.count * bucket.count),
        )) /
      denominator;
    return [
      {
        from: idx / 10,
        to: (idx + 1) / 10,
        count: bucket.count,
        meanProbability: bucket.probability / bucket.count,
        observedRate,
        observedLower95: Math.max(0, center - halfWidth),
        observedUpper95: Math.min(1, center + halfWidth),
      },
    ];
  });
  return { brier: brier / labeled.length, bins, labeledCount: labeled.length };
}
