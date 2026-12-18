import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateCalibration,
  recordForecast,
  recordForecastOutcome,
  readForecastHistory,
} from "../src/lib/forecast-history.ts";

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return Array.from(this.values.keys())[index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, value); }
}

test("forecast updates in one 5-minute bucket are deduplicated", () => {
  const storage = new MemoryStorage();
  const initial = recordForecast(storage, {
    forecastedAt: "2026-12-18T00:00:00.000Z",
    windowStart: "2026-12-18T01:00:00.000Z",
    windowEnd: "2026-12-18T02:00:00.000Z",
    probability: 0.2,
  });
  const updated = recordForecast(storage, {
    forecastedAt: "2026-12-18T00:01:00.000Z",
    windowStart: "2026-12-18T01:04:00.000Z",
    windowEnd: "2026-12-18T02:04:00.000Z",
    probability: 0.4,
  });
  assert.equal(initial.length, 1);
  assert.equal(updated.length, 1);
  assert.equal(updated[0].probability, 0.4);
});

test("labeled outcomes remain stable and calibration ignores uncertain entries", () => {
  const storage = new MemoryStorage();
  recordForecast(storage, {
    forecastedAt: "2026-12-18T00:00:00.000Z",
    windowStart: "2026-12-18T01:00:00.000Z",
    windowEnd: "2026-12-18T02:00:00.000Z",
    probability: 0.1,
  });
  const [entry] = recordForecastOutcome(
    storage,
    String(Date.parse("2026-12-18T01:00:00.000Z")),
    "none",
    "2026-12-18T02:00:00.000Z",
  );
  assert.equal(entry.outcome, "none");
  assert.equal(
    recordForecast(storage, {
      forecastedAt: "2026-12-18T00:02:00.000Z",
      windowStart: "2026-12-18T01:02:00.000Z",
      windowEnd: "2026-12-18T02:02:00.000Z",
      probability: 0.9,
    })[0].outcome,
    "none",
  );
  const second = recordForecast(storage, {
    forecastedAt: "2026-12-18T00:05:00.000Z",
    windowStart: "2026-12-18T01:05:00.000Z",
    windowEnd: "2026-12-18T02:05:00.000Z",
    probability: 0.9,
  })[0];
  recordForecastOutcome(storage, second.id, "uncertain");
  const entries = readForecastHistory(storage);
  const score = calculateCalibration(entries);
  assert.equal(score.labeledCount, 1);
  assert.ok(Math.abs((score.brier ?? 0) - 0.01) < 1e-12);
  assert.equal(score.bins.length, 1);
  assert.equal(score.bins[0].count, 1);
  assert.ok(score.bins[0].observedLower95 <= score.bins[0].observedRate);
  assert.ok(score.bins[0].observedUpper95 >= score.bins[0].observedRate);
});

test("malformed stored history is reported instead of silently discarded", () => {
  const storage = new MemoryStorage();
  storage.setItem("substorm-forecast-history-v1", "{");
  assert.throws(() => readForecastHistory(storage), /beschädigt/);
});
