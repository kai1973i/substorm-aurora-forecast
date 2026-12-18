import assert from "node:assert/strict";
import test from "node:test";
import {
  fillShortGaps,
  hasRegularFeatureWindow,
} from "../src/lib/live.ts";
import type { FiveMinutePoint } from "../src/lib/probabilistic.ts";

const point = (t: number): FiveMinutePoint => ({
  t,
  by: 1,
  bz: -2,
  v: 400,
  n: 3,
});

test("short timestamp gaps are inserted on the regular five-minute grid", () => {
  const start = Date.UTC(2026, 0, 1);
  const result = fillShortGaps([point(start), point(start + 10 * 60_000)]);
  assert.equal(result.imputedBins, 1);
  assert.deepEqual(result.points.map((row) => row.t), [
    start,
    start + 5 * 60_000,
    start + 10 * 60_000,
  ]);
});

test("gaps longer than six samples are not fabricated", () => {
  const start = Date.UTC(2026, 0, 1);
  const result = fillShortGaps([point(start), point(start + 40 * 60_000)]);
  assert.equal(result.imputedBins, 0);
  assert.equal(result.points.length, 2);
});

test("probability features are only used on a regular 4-hour grid", () => {
  const start = Date.UTC(2026, 0, 1);
  const regular = Array.from({ length: 49 }, (_, i) =>
    point(start + i * 5 * 60_000),
  );
  const irregular = regular.map((row) => ({ ...row }));
  irregular[20].t += 5 * 60_000;
  assert.equal(hasRegularFeatureWindow(regular), true);
  assert.equal(hasRegularFeatureWindow(irregular), false);
  assert.equal(hasRegularFeatureWindow(regular.slice(1)), false);
});
