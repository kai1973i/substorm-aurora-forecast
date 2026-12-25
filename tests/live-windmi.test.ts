import { test } from "node:test";
import assert from "node:assert/strict";
import { getLiveForecast } from "../src/lib/live.ts";
import { detectOnsets5Min, simulateWindmi } from "../src/lib/windmi.ts";

const step = 5 * 60_000;
const start = Date.UTC(2025, 0, 1);

async function forecast(hours: number) {
  const samples = Array.from({ length: hours * 12 + 1 }, (_, i) => ({
    t: start + i * step,
    by: 1,
    bz: i < (hours - 7) * 12 ? -5 : 2,
    v: 400,
  }));
  const mag = samples.map((p) => ({
    time_tag: new Date(p.t).toISOString(),
    by_gsm: p.by,
    bz_gsm: p.bz,
  }));
  const wind = samples.map((p) => ({
    time_tag: new Date(p.t).toISOString(),
    proton_speed: p.v,
    proton_density: 5,
  }));
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) =>
    Response.json(String(url).includes("rtsw_mag") ? mag : wind);
  try {
    return { result: await getLiveForecast(true), samples };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test("WINDMI uses up to 48 hours of history but displays only the last seven", async () => {
  const { result, samples } = await forecast(49);
  const history = samples.slice(12);
  const sim = simulateWindmi(history);
  const displayStart = history.length - 85;
  const displayedAl = sim.alModel.slice(displayStart);
  const windmi = result.windmi!;

  assert.equal(windmi.times.length, 85);
  assert.equal(windmi.times[0], new Date(samples.at(-85)!.t).toISOString());
  assert.deepEqual(windmi.al, displayedAl.map((v) => +v.toFixed(1)));
  assert.equal(windmi.alNow, +displayedAl.at(-1)!.toFixed(1));
  assert.equal(windmi.alMin, +Math.min(...displayedAl).toFixed(1));
  assert.equal(windmi.alMax, +Math.max(...displayedAl).toFixed(1));
  assert.equal(windmi.bz.length, windmi.times.length);
  assert.equal(windmi.v.length, windmi.times.length);
  assert.equal(windmi.vswKv.length, windmi.times.length);
  assert.deepEqual(
    windmi.onsets.map((o) => o.time),
    detectOnsets5Min(sim.alModel, sim.times)
      .filter((o) => o.time >= samples.at(-85)!.t)
      .map((o) => new Date(o.time).toISOString()),
  );
  assert.notEqual(windmi.al[0], 0);
  assert.equal(result.seriesLength, 85);
  assert.ok(!result.warnings.some((w) => w.includes("Vorgeschichte")));
});

test("short history still produces a forecast and warns about spin-up", async () => {
  const { result } = await forecast(6);
  assert.equal(result.windmi?.times.length, 73);
  assert.equal(result.windmi?.al[0], 0);
  assert.ok(result.warnings.some((w) => w.includes("Vorgeschichte")));
});

test("probability trend compares the model value with data from 60 minutes earlier", async () => {
  const { result } = await forecast(30);
  assert.ok(result.probability);
  assert.ok(result.probabilityTrend);
  assert.ok(
    result.probabilityTrend.previousPercent >= 0 && result.probabilityTrend.previousPercent <= 100,
  );
  assert.ok(Number.isFinite(result.probabilityTrend.deltaPp));

  // 4.5 h yield 55 bins: enough for the current probability (49), but fewer than 49 bins
  // remain 60 minutes earlier, so no trend is claimed.
  const short = await forecast(4.5);
  assert.ok(short.result.probability);
  assert.equal(short.result.probabilityTrend, null);
});
