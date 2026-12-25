import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  ONSET_FEATURE_COLUMNS,
  ONSET_HORIZONS,
  ONSET_MODEL_NAMES,
  computeOnsetFeatures,
  shiftL1RowsToEarth,
  type OnsetRawRow,
} from "../src/lib/substorm-onset-features.ts";
import {
  parseOnsetManifest,
  parseOnsetModelBundle,
  type OnsetModelManifest,
  type OnsetModelPredictions,
  type OnsetModelSet,
} from "../src/lib/substorm-onset-models.ts";
import {
  buildOnsetLiveData,
  buildSubstormOnsetStatus,
  type OnsetLiveData,
  type SubstormOnsetQuality,
} from "../src/lib/substorm-onset.ts";

interface GoldenPrediction {
  raw: Record<string, Record<string, number>>;
  probability: Record<string, Record<string, number>>;
}

interface GoldenCase {
  issueMs: number;
  rangeEndMs: number;
  rawRows: Array<Record<string, number | null>>;
  features: Array<number | null>;
  quality: Record<string, number>;
  prediction: GoldenPrediction;
}

const MODEL_DIR = new URL("../public/models/substorm-onset/", import.meta.url);
const manifestText = readFileSync(new URL("live_models.json", MODEL_DIR), "utf8");
const manifest = JSON.parse(manifestText) as OnsetModelManifest;
const fileTexts = new Map<string, string>([
  ["live_models.json", manifestText],
  ...[
    ...new Set(
      ONSET_MODEL_NAMES.flatMap((model) =>
        ONSET_HORIZONS.map((h) => manifest.models[model].horizons[String(h)].model_file),
      ),
    ),
  ].map((name) => [name, readFileSync(new URL(name, MODEL_DIR), "utf8")] as const),
]);
const models: OnsetModelSet = parseOnsetModelBundle(manifestText, fileTexts);

const fixture = JSON.parse(
  readFileSync(new URL("./fixtures/substormOnsetGolden.json", import.meta.url), "utf8"),
) as {
  featureColumns: string[];
  liveCase: GoldenCase & { shift: { meta: Record<string, number> } };
  vxGoldenCase: GoldenCase & {
    shiftMeta: Record<string, number>;
    fallbackFeatures: Array<number | null>;
    fallbackPrediction: GoldenPrediction;
  };
};

function finiteOrNaN(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : Number.NaN;
}

/** Build raw L1 rows like the SWPC collector: actual vx GSE if present, otherwise -speed. */
function rawRowsFromGolden(
  rows: Array<Record<string, number | null>>,
  useVxGse: boolean,
): OnsetRawRow[] {
  return rows.map((row) => {
    const speed = finiteOrNaN(row.speed);
    const density = finiteOrNaN(row.density);
    const vxGse = finiteOrNaN(row.vx_gse);
    return {
      tMs: row.tMs as number,
      bt: finiteOrNaN(row.bt),
      bx_gsm: finiteOrNaN(row.bx_gsm),
      by_gsm: finiteOrNaN(row.by_gsm),
      bz_gsm: finiteOrNaN(row.bz_gsm),
      speed,
      density,
      temperature: finiteOrNaN(row.temperature),
      vx: useVxGse && Number.isFinite(vxGse) ? vxGse : Number.isFinite(speed) ? -speed : Number.NaN,
      pressure:
        Number.isFinite(density) && Number.isFinite(speed)
          ? 2.0e-6 * density * speed * speed
          : Number.NaN,
    };
  });
}

function liveData(
  rows: Array<Record<string, number | null>>,
  rangeEndMs: number,
  useVxGse = true,
): OnsetLiveData {
  return {
    source: "SOLAR1",
    fallbackUsed: false,
    rawRows: rawRowsFromGolden(rows, useVxGse),
    referenceMs: rangeEndMs,
    ignoredForbiddenRows: 0,
  };
}

function assertFeatures(
  actual: readonly number[],
  expected: readonly (number | null)[],
  label: string,
): void {
  assert.equal(actual.length, 64);
  for (let i = 0; i < expected.length; i++) {
    const value = expected[i];
    if (value === null) {
      assert.ok(
        Number.isNaN(actual[i]),
        `${label}[${ONSET_FEATURE_COLUMNS[i]}] should be NaN`,
      );
    } else {
      const tolerance = 1e-5 * Math.max(1, Math.abs(value));
      assert.ok(
        Math.abs(actual[i] - value) <= tolerance,
        `${label}[${ONSET_FEATURE_COLUMNS[i]}]: ${actual[i]} vs ${value}`,
      );
    }
  }
}

function assertPrediction(
  actual: OnsetModelPredictions,
  expected: GoldenPrediction,
  label: string,
): void {
  for (const model of ONSET_MODEL_NAMES) {
    for (const horizon of ONSET_HORIZONS) {
      const got = actual[model][horizon];
      const raw = expected.raw[model][String(horizon)];
      const probability = expected.probability[model][String(horizon)];
      assert.ok(
        Math.abs(got.raw - raw) <= 5e-3 + 1e-5 * Math.abs(raw),
        `${label} ${model}/h${horizon} raw: ${got.raw} vs ${raw}`,
      );
      assert.ok(
        Math.abs(got.probability - probability) <= 2e-4,
        `${label} ${model}/h${horizon} prob: ${got.probability} vs ${probability}`,
      );
    }
  }
}

function assertQuality(actual: SubstormOnsetQuality, expected: Record<string, number>): void {
  for (const key of [
    "rawRowsIn120minWindow",
    "rawCoverage120",
    "imfValidFrac120",
    "plasmaValidFrac120",
    "imfFilledFrac120",
    "plasmaFilledFrac120",
    "newellCov120",
    "vbsCov120",
    "tailGapMinutes",
  ] as const) {
    const got = actual[key];
    assert.ok(got !== null, `${key} must be present`);
    const tolerance = 1e-5 * Math.max(1, Math.abs(expected[key]));
    assert.ok(
      Math.abs(got - expected[key]) <= tolerance,
      `${key}: ${got} vs ${expected[key]}`,
    );
  }
}

test("manifest and six boosters match the 64-feature contract", () => {
  assert.deepEqual([...manifest.feature_columns], [...ONSET_FEATURE_COLUMNS]);
  assert.deepEqual(fixture.featureColumns, [...ONSET_FEATURE_COLUMNS]);
  assert.deepEqual(parseOnsetManifest(manifestText).feature_columns, [...ONSET_FEATURE_COLUMNS]);
  for (const model of ONSET_MODEL_NAMES) {
    for (const horizon of ONSET_HORIZONS) {
      assert.ok(models[model][horizon], `${model}/h${horizon} parsed`);
    }
  }
  // The manifest pins size and SHA-256 of every shipped booster file.
  const files = manifest.files as Array<{ path: string; bytes: number; sha256: string }>;
  assert.equal(files.length, 6);
  for (const entry of files) {
    const data = readFileSync(new URL(entry.path, MODEL_DIR));
    assert.equal(data.length, entry.bytes, `${entry.path} bytes`);
    assert.equal(createHash("sha256").update(data).digest("hex"), entry.sha256, `${entry.path} sha256`);
  }
});

test("golden live case: shift, 64 features, quality and calibrated probabilities", () => {
  const c = fixture.liveCase;
  const rows = rawRowsFromGolden(c.rawRows, true);
  const shifted = shiftL1RowsToEarth(rows);
  assert.deepEqual(shifted.meta, c.shift.meta);

  const issueMs = Math.floor(c.rangeEndMs / 60_000) * 60_000 + 60_000;
  assert.equal(issueMs, c.issueMs);
  const featureResult = computeOnsetFeatures(shifted.rows, issueMs);
  assert.ok(featureResult);
  assertFeatures(featureResult.features, c.features, "live");

  const status = buildSubstormOnsetStatus({
    data: liveData(c.rawRows, c.rangeEndMs),
    models,
    modelState: "ready",
  });
  assert.equal(status.status, "ok");
  assert.equal(status.issueMs, c.issueMs);
  assert.equal(status.headline, "Wahrscheinlichkeiten für 15/30/60 min");
  assert.equal(status.featureCount, 64);
  assert.equal(status.source, "SOLAR1");
  assert.ok(status.probabilities);
  assertQuality(status.quality!, c.quality);
  assertPrediction(status.probabilities!, c.prediction, "live");
  assert.match(status.modelNote, /Newell & Gjerloev/);
  assert.doesNotMatch(status.modelNote, /Maimaiti/i);
});

test("golden vx case: actual proton_vx_gse differs from the -speed fallback", () => {
  const c = fixture.vxGoldenCase;
  const rangeEndMs = c.rangeEndMs;

  assert.deepEqual(shiftL1RowsToEarth(rawRowsFromGolden(c.rawRows, true)).meta, c.shiftMeta);
  assert.deepEqual(shiftL1RowsToEarth(rawRowsFromGolden(c.rawRows, false)).meta, c.shiftMeta);

  // Actual GSE vx where present, -speed only on missing rows.
  const actualRows = rawRowsFromGolden(c.rawRows, true);
  const expectedActual = c.rawRows.find((r) => typeof r.vx_gse === "number")!;
  const actualRawRow = actualRows.find((r) => r.tMs === expectedActual.tMs)!;
  assert.equal(actualRawRow.vx, expectedActual.vx_gse);
  assert.notEqual(actualRawRow.vx, -(expectedActual.speed as number));
  const missing = c.rawRows.find((r) => r.vx_gse === null)!;
  const fallbackRawRow = actualRows.find((r) => r.tMs === missing.tMs)!;
  assert.equal(fallbackRawRow.vx, -(missing.speed as number));

  const actualStatus = buildSubstormOnsetStatus({
    data: liveData(c.rawRows, rangeEndMs, true),
    models,
    modelState: "ready",
  });
  assert.equal(actualStatus.status, "ok");
  assert.equal(actualStatus.issueMs, c.issueMs);
  assert.ok(actualStatus.probabilities);
  assertQuality(actualStatus.quality!, c.quality);
  assertPrediction(actualStatus.probabilities!, c.prediction, "actual vx");

  const actualFeatures = computeOnsetFeatures(
    shiftL1RowsToEarth(rawRowsFromGolden(c.rawRows, true)).rows,
    c.issueMs,
  );
  assert.ok(actualFeatures);
  assertFeatures(actualFeatures.features, c.features, "actual vx");

  const fallbackStatus = buildSubstormOnsetStatus({
    data: liveData(c.rawRows, rangeEndMs, false),
    models,
    modelState: "ready",
  });
  assert.equal(fallbackStatus.status, "ok");
  assert.ok(fallbackStatus.probabilities);
  assertPrediction(fallbackStatus.probabilities!, c.fallbackPrediction, "fallback -speed");

  const fallbackFeatures = computeOnsetFeatures(
    shiftL1RowsToEarth(rawRowsFromGolden(c.rawRows, false)).rows,
    c.issueMs,
  );
  assert.ok(fallbackFeatures);
  assertFeatures(fallbackFeatures.features, c.fallbackFeatures, "fallback -speed");

  let maxProbDiff = 0;
  for (const model of ONSET_MODEL_NAMES) {
    for (const horizon of ONSET_HORIZONS) {
      const a = actualStatus.probabilities![model][horizon].probability;
      const b = fallbackStatus.probabilities![model][horizon].probability;
      maxProbDiff = Math.max(maxProbDiff, Math.abs(a - b));
    }
  }
  assert.ok(maxProbDiff > 2e-4, "actual vx and fallback must differ");
});

test("insufficient coverage never emits probabilities", () => {
  // Missing Bx makes every IMF minute invalid.
  const c = fixture.liveCase;
  const noBxRows = rawRowsFromGolden(c.rawRows, true).map((row) => ({
    ...row,
    bx_gsm: Number.NaN,
  }));
  const noBx = buildSubstormOnsetStatus({
    data: {
      source: "SOLAR1",
      fallbackUsed: false,
      rawRows: noBxRows,
      referenceMs: c.rangeEndMs,
      ignoredForbiddenRows: 0,
    },
    models,
    modelState: "ready",
  });
  assert.equal(noBx.status, "incomplete");
  assert.equal(noBx.headline, "Keine Aussage – Eingaben unvollständig");
  assert.equal(noBx.probabilities, null);
  assert.equal(noBx.quality!.imfValidFrac120, 0);
  assert.match(noBx.detail, /IMF gültig 0,0 %/);

  // Only 80 raw minutes: Earth history covers well under 50 % of the 120-min window.
  const shortRows = c.rawRows.slice(0, 80);
  const lastRawMs = shortRows[shortRows.length - 1].tMs as number;
  const short = buildSubstormOnsetStatus({
    data: liveData(shortRows, lastRawMs, true),
    models,
    modelState: "ready",
  });
  assert.equal(short.status, "incomplete");
  assert.equal(short.probabilities, null);
  assert.ok(short.quality!.rawCoverage120 < 0.5);
  assert.match(short.detail, /Rohabdeckung 120 min/);

  // Without speed (mag only), the shift drops every row and no Earth minute remains.
  const magOnlyRows = rawRowsFromGolden(c.rawRows, true).map((row) => ({
    ...row,
    speed: Number.NaN,
    vx: Number.NaN,
    density: Number.NaN,
    temperature: Number.NaN,
    pressure: Number.NaN,
  }));
  const noShift = buildSubstormOnsetStatus({
    data: {
      source: "SOLAR1",
      fallbackUsed: false,
      rawRows: magOnlyRows,
      referenceMs: c.rangeEndMs,
      ignoredForbiddenRows: 0,
    },
    models,
    modelState: "ready",
  });
  assert.equal(noShift.status, "incomplete");
  assert.equal(noShift.probabilities, null);
  assert.match(noShift.detail, /keine Erdzeit-Minuten/);
  assert.match(noShift.detail, /ohne Geschwindigkeit/);
});

test("model loading, model error and data error states stay without probabilities", () => {
  const c = fixture.liveCase;
  const data = liveData(c.rawRows, c.rangeEndMs);

  const loading = buildSubstormOnsetStatus({ data, models: null, modelState: "loading" });
  assert.equal(loading.status, "loading");
  assert.equal(loading.probabilities, null);
  assert.match(loading.headline, /Modell wird geladen/);

  const modelError = buildSubstormOnsetStatus({ data, models: null, modelState: "error" });
  assert.equal(modelError.status, "model_error");
  assert.equal(modelError.probabilities, null);
  assert.match(modelError.headline, /Modell nicht geladen/);

  const dataError = buildSubstormOnsetStatus({
    data: null,
    dataError: "Keine aktive zulässige SWPC-Quelle.",
    models,
    modelState: "ready",
  });
  assert.equal(dataError.status, "data_error");
  assert.equal(dataError.probabilities, null);
  assert.equal(dataError.issueMs, null);
  assert.match(dataError.headline, /Live-Daten nicht verfügbar/);
});

test("SWPC source policy: SOLAR-1 primary, ACE backup, DSCOVR/IMAP never used", () => {
  const base = Date.UTC(2026, 0, 1, 12, 0, 0);
  const tag = (minute: number) => new Date(base + minute * 60_000).toISOString().replace(".000Z", "");
  const magRow = (minute: number, source: string, active: boolean, bz: number | null) => ({
    time_tag: tag(minute),
    source,
    active,
    bt: 5,
    bx_gsm: 1,
    by_gsm: 2,
    bz_gsm: bz,
  });
  const windRow = (
    minute: number,
    source: string,
    active: boolean,
    overrides: Record<string, number | null> = {},
  ) => ({
    time_tag: tag(minute),
    source,
    active,
    proton_speed: 400,
    proton_vx_gse: -380,
    proton_density: 5,
    proton_temperature: 100_000,
    ...overrides,
  });

  // SOLAR1 active, ACE also active (backup only, must not be used), IMAP/DSCOVR ignored.
  const mag = [
    magRow(0, "SOLAR1", true, -3),
    magRow(1, "SOLAR1", true, null),
    magRow(0, "ACE", true, -99),
    magRow(1, "IMAP", false, -50),
    magRow(2, "DSCOVR", true, -60),
  ];
  const wind = [
    windRow(0, "SOLAR1", true),
    windRow(1, "SOLAR1", true, {
      proton_vx_gse: null,
      proton_density: null,
      proton_temperature: null,
    }),
    windRow(0, "ACE", true),
    windRow(2, "DSCOVR", true),
  ];
  // Duplicate observation minutes keep the last row (like the Python loader).
  mag.push(magRow(0, "SOLAR1", true, -4));

  const primary = buildOnsetLiveData(mag, wind);
  assert.equal(primary.error, null);
  assert.ok(primary.data);
  assert.equal(primary.data.source, "SOLAR1");
  assert.equal(primary.data.fallbackUsed, false);
  assert.equal(primary.data.ignoredForbiddenRows, 3);
  assert.equal(primary.data.referenceMs, base + 60_000);
  assert.equal(primary.data.rawRows.length, 2);
  assert.equal(primary.data.rawRows[0].bz_gsm, -4);
  assert.equal(primary.data.rawRows[0].vx, -380);
  assert.equal(primary.data.rawRows[0].pressure, 2.0e-6 * 5 * 400 * 400);
  const second = primary.data.rawRows[1];
  assert.ok(Number.isNaN(second.bz_gsm));
  assert.equal(second.vx, -400);
  assert.ok(Number.isNaN(second.temperature));
  assert.ok(Number.isNaN(second.pressure));

  // SOLAR1 inactive -> ACE is the backup; DSCOVR active rows never win.
  const aceData = buildOnsetLiveData(
    [magRow(0, "SOLAR1", false, -3), magRow(0, "ACE", true, -7), magRow(1, "DSCOVR", true, -60)],
    [windRow(0, "SOLAR1", false), windRow(0, "ACE", true)],
  );
  assert.equal(aceData.error, null);
  assert.equal(aceData.data?.source, "ACE");
  assert.equal(aceData.data?.fallbackUsed, true);
  assert.equal(aceData.data?.rawRows.length, 1);
  assert.equal(aceData.data?.rawRows[0].bz_gsm, -7);

  // No active SOLAR1/ACE rows -> explicit error, never mixes in forbidden sources.
  const none = buildOnsetLiveData(
    [magRow(0, "IMAP", true, -3), magRow(0, "DSCOVR", true, -4)],
    [windRow(0, "IMAP", true), windRow(0, "DSCOVR", true)],
  );
  assert.equal(none.data, null);
  assert.match(none.error ?? "", /weder SOLAR-1 noch ACE als aktiv/);

  const empty = buildOnsetLiveData([], [windRow(0, "SOLAR1", true)]);
  assert.equal(empty.data, null);
  assert.match(empty.error ?? "", /keine vollständigen 1-Minuten-Rohdaten/);
});
