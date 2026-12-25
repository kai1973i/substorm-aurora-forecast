import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  STORM_DEMOS,
  deriveStormDemo,
  type StormDemoSource,
} from "../src/lib/storm-demo.ts";

function loadStorm(slug: string): StormDemoSource {
  return JSON.parse(
    readFileSync(new URL(`../public/data/storms/${slug}.json`, import.meta.url), "utf8"),
  ) as StormDemoSource;
}

function demo(grade: "G3" | "G4") {
  const config = STORM_DEMOS.find((entry) => entry.grade === grade);
  assert.ok(config, `Demo-Konfiguration für ${grade} fehlt`);
  const source = loadStorm(config.slug);
  return { config, source, facts: deriveStormDemo(config, source) };
}

test("Demo-Beispiele: genau ein G3- und ein G4-Sturm aus dem Archiv", () => {
  assert.deepEqual(
    STORM_DEMOS.map((entry) => entry.grade),
    ["G3", "G4"],
  );
  const g3 = demo("G3");
  const g4 = demo("G4");
  assert.equal(g3.source.level, "G3");
  assert.equal(g4.source.level, "G4");
  assert.equal(g3.facts.slug, "2024-10-06");
  assert.equal(g4.facts.slug, "2024-10-10");
  assert.notEqual(g3.facts.slug, g4.facts.slug);
});

test("G3-Beispiel 2024-10-06: Werte stammen aus dem Archiv", () => {
  const { facts } = demo("G3");
  const focus = facts.focusOnset;
  assert.ok(focus);
  assert.equal(new Date(focus.timeMs).toISOString(), "2024-10-08T08:20:00.000Z");
  assert.equal(focus.maxProbMs, Date.parse("2024-10-08T07:20:00.000Z"));
  assert.ok(Math.abs((focus.maxProb ?? 0) - 0.9173) < 0.002);
  assert.equal(focus.alertStartMs, Date.parse("2024-10-08T01:50:00.000Z"));
  assert.ok(Math.abs((focus.probAtOnset ?? 0) - 0.6417) < 0.002);
  assert.equal(facts.al.minObs?.value, -1237.4);
  assert.equal(facts.al.minModel?.value, -935.3);
  assert.equal(facts.al.arv, 0.672);
  assert.equal(facts.al.cor, 0.668);
  assert.equal(facts.prob.hits, 19);
  assert.equal(facts.prob.onsets, 36);
  assert.equal(facts.prob.auc, 0.757);
  assert.equal(facts.prob.brier, 0.2432);
  assert.equal(facts.prob.baseRate, 0.436);
  assert.ok(facts.focusChart.times.length > 50);
  assert.equal(facts.focusChart.times[0], focus.timeMs - 3 * 3600_000);
  assert.ok(facts.focusChart.times[facts.focusChart.times.length - 1] <= focus.timeMs + 2 * 3600_000);
  assert.ok(facts.focusChart.times.every((t) => t <= focus.timeMs + 2 * 3600_000));
});

test("G4-Beispiel 2024-10-10: Werte stammen aus dem Archiv", () => {
  const { facts } = demo("G4");
  const focus = facts.focusOnset;
  assert.ok(focus);
  assert.equal(new Date(focus.timeMs).toISOString(), "2024-10-10T16:41:00.000Z");
  assert.equal(focus.maxProbMs, Date.parse("2024-10-10T16:30:00.000Z"));
  assert.ok(Math.abs((focus.maxProb ?? 0) - 0.9999) < 0.001);
  assert.equal(focus.alertStartMs, Date.parse("2024-10-10T15:45:00.000Z"));
  assert.ok((focus.probAtOnset ?? 0) > 0.99);
  assert.equal(facts.al.minObs?.value, -3226.2);
  assert.equal(facts.al.minModel?.value, -3972.2);
  assert.equal(facts.al.arv, 2.67);
  assert.equal(facts.prob.hits, 22);
  assert.equal(facts.prob.onsets, 32);
  assert.equal(facts.observedOnsets, 35);
  assert.equal(facts.prob.auc, 0.85);
  assert.equal(facts.prob.brier, 0.145);
  assert.equal(facts.prob.baseRate, 0.415);
  assert.equal(facts.prob.threshold, 0.5);
  assert.ok(facts.focusChart.times.length > 50);
  assert.ok(
    facts.focusChart.thresholdPct.every((v) => v === null || v === 50),
  );
});
