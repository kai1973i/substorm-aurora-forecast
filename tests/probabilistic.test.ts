import assert from "node:assert/strict";
import test from "node:test";
import {
  computeProbFeatures,
  predictOnsetProbability,
  type FiveMinutePoint,
  PROB_MODEL,
} from "../src/lib/probabilistic.ts";

function series(length: number): FiveMinutePoint[] {
  return Array.from({ length }, (_, i) => ({
    t: Date.UTC(2026, 0, 1) + i * 5 * 60_000,
    by: 2,
    bz: -5,
    v: 400,
    n: 4,
  }));
}

test("model features require a complete four-hour history and produce finite probabilities", () => {
  assert.equal(computeProbFeatures(series(48)), null);
  const data = series(49);
  const features = computeProbFeatures(data);
  const result = predictOnsetProbability(data);
  assert.equal(features?.length, PROB_MODEL.features.length);
  assert.ok(result);
  assert.ok(Number.isFinite(result.probability));
  assert.ok(result.probability >= 0 && result.probability <= 1);
});
