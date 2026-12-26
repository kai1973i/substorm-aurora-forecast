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
  ONSET_MAX_DATA_AGE_MINUTES,
  buildOnsetLiveData,
  buildSubstormOnsetStatus,
  type OnsetLiveData,
  type SubstormOnsetQuality,
} from "../src/lib/substorm-onset.ts";
import {
  ONSET_HISTORY_HOURS,
  ONSET_HISTORY_POINTS,
  ONSET_HISTORY_STEP_MINUTES,
  buildOnsetHistory,
} from "../src/lib/substorm-onset-history.ts";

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
  assert.equal(actual.length, ONSET_FEATURE_COLUMNS.length);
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

test("manifest and six boosters match the 99-feature contract", () => {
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

test("golden live case: shift, 99 features, quality and calibrated probabilities", () => {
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
    nowMs: c.issueMs,
  });
  assert.equal(status.status, "ok");
  assert.equal(status.issueMs, c.issueMs);
  assert.equal(status.headline, "Wahrscheinlichkeiten für 15/30/60 min");
  assert.equal(status.featureCount, ONSET_FEATURE_COLUMNS.length);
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
    nowMs: c.issueMs,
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
    nowMs: c.issueMs,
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
    nowMs: c.issueMs,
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
    nowMs: lastRawMs + 60_000,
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
    nowMs: c.issueMs,
  });
  assert.equal(noShift.status, "incomplete");
  assert.equal(noShift.probabilities, null);
  assert.match(noShift.detail, /keine Erdzeit-Minuten/);
  assert.match(noShift.detail, /ohne Geschwindigkeit/);
});

test("model loading, model error and data error states stay without probabilities", () => {
  const c = fixture.liveCase;
  const data = liveData(c.rawRows, c.rangeEndMs);

  const loading = buildSubstormOnsetStatus({
    data,
    models: null,
    modelState: "loading",
    nowMs: c.issueMs,
  });
  assert.equal(loading.status, "loading");
  assert.equal(loading.probabilities, null);
  assert.match(loading.headline, /Modell wird geladen/);

  const modelError = buildSubstormOnsetStatus({
    data,
    models: null,
    modelState: "error",
    nowMs: c.issueMs,
  });
  assert.equal(modelError.status, "model_error");
  assert.equal(modelError.probabilities, null);
  assert.match(modelError.headline, /Modell nicht geladen/);

  const dataError = buildSubstormOnsetStatus({
    data: null,
    dataError: "Keine aktive zulässige SWPC-Quelle.",
    models,
    modelState: "ready",
    nowMs: c.issueMs,
  });
  assert.equal(dataError.status, "data_error");
  assert.equal(dataError.probabilities, null);
  assert.equal(dataError.issueMs, null);
  assert.match(dataError.headline, /Live-Daten nicht verfügbar/);
});

test("stale SWPC data suppress probabilities after 15 minutes", () => {
  const c = fixture.liveCase;
  const data = liveData(c.rawRows, c.rangeEndMs);
  const base = { data, models, modelState: "ready" as const };
  const referenceMs = c.rangeEndMs;
  const minuteMs = 60_000;

  // 10 minutes old: still fresh.
  const fresh = buildSubstormOnsetStatus({ ...base, nowMs: referenceMs + 10 * minuteMs });
  assert.equal(fresh.status, "ok");
  assert.ok(fresh.probabilities);
  assert.equal(fresh.dataAgeMinutes, 10);

  // Exactly at the limit: still ok (stale starts strictly above 15 minutes).
  const boundary = buildSubstormOnsetStatus({
    ...base,
    nowMs: referenceMs + ONSET_MAX_DATA_AGE_MINUTES * minuteMs,
  });
  assert.equal(boundary.status, "ok");
  assert.ok(boundary.probabilities);
  assert.equal(boundary.dataAgeMinutes, ONSET_MAX_DATA_AGE_MINUTES);

  // One millisecond beyond 15 minutes: no probabilities, no quality values.
  const stale = buildSubstormOnsetStatus({
    ...base,
    nowMs: referenceMs + ONSET_MAX_DATA_AGE_MINUTES * minuteMs + 1,
  });
  assert.equal(stale.status, "stale");
  assert.equal(stale.probabilities, null);
  assert.equal(stale.quality, null);
  assert.equal(stale.dataAgeMinutes, ONSET_MAX_DATA_AGE_MINUTES + 1);
  assert.equal(stale.issueMs, c.issueMs);
  assert.equal(stale.headline, "Keine Aussage – SWPC-Daten veraltet");
  assert.match(stale.detail, /Quelle SOLAR1/);
  assert.match(stale.detail, /16 min alt \(Grenze 15 min\)/);
  assert.match(stale.detail, /keine Wahrscheinlichkeit berechnet/);
  assert.match(stale.inputsText, /Datenalter über 15 Minuten/);

  // One hour old: still stale, probabilities stay null.
  const old = buildSubstormOnsetStatus({ ...base, nowMs: referenceMs + 60 * minuteMs });
  assert.equal(old.status, "stale");
  assert.equal(old.probabilities, null);
  assert.equal(old.dataAgeMinutes, 60);
  assert.match(old.detail, /60 min alt/);

  // Age check wins over incomplete coverage: old short input is stale, not incomplete.
  const shortRows = c.rawRows.slice(0, 80);
  const lastRawMs = shortRows[shortRows.length - 1].tMs as number;
  const staleShort = buildSubstormOnsetStatus({
    data: liveData(shortRows, lastRawMs, true),
    models,
    modelState: "ready",
    nowMs: lastRawMs + 30 * minuteMs,
  });
  assert.equal(staleShort.status, "stale");
  assert.equal(staleShort.probabilities, null);

  // Model loading/error states still take precedence over the data-age check.
  const loading = buildSubstormOnsetStatus({
    ...base,
    models: null,
    modelState: "loading",
    nowMs: referenceMs + 60 * minuteMs,
  });
  assert.equal(loading.status, "loading");
  const modelError = buildSubstormOnsetStatus({
    ...base,
    models: null,
    modelState: "error",
    nowMs: referenceMs + 60 * minuteMs,
  });
  assert.equal(modelError.status, "model_error");
});

test("v5 calibration metrics stay aggregated, match the manifest thresholds and keep the test locked", () => {
  const holdoutText = readFileSync(
    new URL("../public/data/onset-holdout.json", import.meta.url),
    "utf8",
  );
  const holdout = JSON.parse(holdoutText) as {
    schema: string;
    source: string;
    evaluatedAt: string;
    evaluation: Record<string, any>;
    calibration: Record<string, any>;
    models: Record<string, Record<string, any>>;
  };
  assert.equal(holdout.schema, "onset-calibration-v2");
  assert.match(holdout.source, /v5_training_report\.json/);
  assert.equal(holdout.evaluation.kind, "calibration");
  assert.equal(holdout.evaluation.rows, 525_420);
  assert.ok(holdout.evaluation.onsets > 0);
  assert.equal(holdout.evaluation.start, "2025-11-01T00:00:00Z");
  assert.equal(holdout.evaluation.endExclusive, "2026-10-31T21:00:00Z");
  assert.equal(holdout.evaluation.lastIssue, "2026-10-31T20:59:00Z");
  assert.equal(holdout.evaluation.labelSourceId, "newell_gjerloev_2011");
  assert.equal(holdout.evaluation.testWindow.start, "2026-11-01T00:00:00Z");
  assert.equal(holdout.evaluation.testWindow.endExclusive, "2027-10-31T23:00:00Z");
  assert.equal(holdout.evaluation.testWindow.status, "locked");
  assert.equal(holdout.evaluation.testWindow.evaluated, false);
  assert.equal(holdout.calibration.method, "isotonic_linear");
  assert.equal(holdout.calibration.windowDays, 365);
  assert.equal(holdout.calibration.start, "2025-11-01T00:00:00Z");
  assert.equal(holdout.calibration.endExclusive, "2026-10-31T21:00:00Z");
  assert.equal(holdout.calibration.rows, 525_420);
  assert.equal(holdout.calibration.usedForThresholds, true);

  for (const model of ONSET_MODEL_NAMES) {
    for (const horizon of ONSET_HORIZONS) {
      const h = String(horizon);
      const entry = holdout.models[model]?.[h];
      assert.ok(entry, `${model}/h${h} in onset-holdout.json`);
      assert.deepEqual(
        entry.thresholds,
        manifest.models[model].horizons[h].thresholds,
        `${model}/h${h} thresholds match manifest`,
      );
      assert.ok(entry.calibrationPositiveRate > 0 && entry.calibrationPositiveRate < 1);
      assert.equal(entry.overall.n, 525_420);
      for (const key of [
        "prevalence",
        "tss",
        "hss",
        "precision",
        "recall",
        "prAuc",
        "brier",
        "falseAlarmsPerDay",
        "alarmRate",
      ]) {
        assert.ok(
          typeof entry.overall[key] === "number" && Number.isFinite(entry.overall[key]),
          `${model}/h${h} overall.${key}`,
        );
      }
      assert.ok(entry.overall.precision > 0 && entry.overall.precision <= 1);
      assert.ok(entry.overall.recall > 0 && entry.overall.recall <= 1);
      assert.ok(entry.overall.tss > 0.3 && entry.overall.tss < 0.85);
      assert.ok(entry.overall.brier > 0 && entry.overall.brier < 0.2);

      const rel = entry.reliability;
      assert.equal(rel.n, 525_420);
      assert.ok(Array.isArray(rel.bins) && rel.bins.length >= 4 && rel.bins.length <= 10);
      let previousBin = -1;
      let weightedGap = 0;
      let maxGap = 0;
      let tailGap: number | null = null;
      for (const bin of rel.bins) {
        assert.ok(bin.bin > previousBin, `${model}/h${h} bins sorted`);
        previousBin = bin.bin;
        assert.ok(bin.count > 0);
        assert.ok(bin.lower < bin.upper);
        assert.ok(bin.meanPredicted >= 0 && bin.meanPredicted <= 1);
        assert.ok(bin.observedRate >= 0 && bin.observedRate <= 1);
        assert.ok(bin.absGap >= 0);
        weightedGap += (bin.count / rel.n) * bin.absGap;
        maxGap = Math.max(maxGap, bin.absGap);
        if (bin.lower >= 0.3) tailGap = Math.max(tailGap ?? 0, bin.absGap);
      }
      assert.ok(
        Math.abs(rel.ece - weightedGap) < 1e-6,
        `${model}/h${h} ECE equals weighted bin gap`,
      );
      assert.ok(Math.abs(rel.maxAbsGap - maxGap) < 1e-9, `${model}/h${h} max bin gap`);
      if (tailGap === null) assert.equal(rel.tailGap, null);
      else assert.ok(Math.abs(rel.tailGap - tailGap) < 1e-9, `${model}/h${h} tail gap`);

      for (const point of ["tss_optimal", "alarm_budget_1pct", "alarm_budget_5pct"] as const) {
        const op = entry.operatingPoints[point];
        assert.equal(op.threshold, entry.thresholds[point]);
        assert.ok(op.tss >= 0 && op.tss <= 1);
        assert.ok(op.precision >= 0 && op.precision <= 1);
        assert.ok(op.recall >= 0 && op.recall <= 1);
        assert.ok(op.falseAlarmsPerDay >= 0);
        assert.ok(op.alarmRate >= 0 && op.alarmRate <= 1);
      }
    }
  }

  // Budget thresholds are stricter than the TSS-optimal threshold.
  for (const model of ONSET_MODEL_NAMES) {
    for (const horizon of ONSET_HORIZONS) {
      const t = holdout.models[model][String(horizon)].thresholds;
      assert.ok(t.tss_optimal < t.alarm_budget_5pct, `${model}/h${horizon} 5 % > TSS-optimal`);
      assert.ok(t.alarm_budget_5pct < t.alarm_budget_1pct, `${model}/h${horizon} 1 % > 5 %`);
    }
  }

  // Aggregated values only: no raw rows, labels or local paths in the public file.
  assert.ok(holdoutText.length < 100_000);
  assert.doesNotMatch(holdoutText, /\/workspace|\/tmp\/|files_fingerprint|feature_columns|time_tag/);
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

test("24 h onset probability history is causal, aligned and keeps missing windows null", () => {
  const c = fixture.liveCase;
  const data = liveData(c.rawRows, c.rangeEndMs);
  const base = { data, models };

  const result = buildOnsetHistory(base);
  assert.equal(ONSET_HISTORY_HOURS, 24);
  assert.equal(ONSET_HISTORY_STEP_MINUTES, 15);
  assert.equal(ONSET_HISTORY_POINTS, 97);
  assert.equal(result.totalPoints, 97);
  assert.equal(result.times.length, 97);
  assert.equal(result.issueMs, c.issueMs);
  assert.equal(result.fromMs, c.issueMs - 24 * 3600 * 1000);
  assert.equal(result.toMs, c.issueMs);
  assert.equal(result.times[0], result.fromMs);
  assert.equal(result.times[result.times.length - 1], c.issueMs);
  for (let i = 1; i < result.times.length; i++) {
    assert.equal(result.times[i] - result.times[i - 1], 15 * 60_000);
  }

  // The newest point equals the current live tile probabilities exactly.
  const status = buildSubstormOnsetStatus({ data, models, modelState: "ready", nowMs: c.issueMs });
  assert.equal(status.status, "ok");
  assert.ok(status.probabilities);
  const lastIndex = result.times.length - 1;
  for (const model of ONSET_MODEL_NAMES) {
    for (const horizon of ONSET_HORIZONS) {
      const values = result.probabilities[model][horizon];
      assert.equal(values.length, result.times.length);
      const last = values[lastIndex];
      assert.equal(typeof last, "number");
      assert.ok(
        Math.abs((last as number) - status.probabilities![model][horizon].probability) < 1e-12,
        `${model}/h${horizon}: current history point equals tile`,
      );
      for (const value of values) {
        if (value !== null) assert.ok(value >= 0 && value <= 1, `${model}/h${horizon} in [0,1]`);
      }
    }
  }

  // Golden raw rows span only about 4.3 h: early points of the 24 h window stay null.
  const firstRawMs = c.rawRows[0].tMs as number;
  assert.ok(firstRawMs > result.fromMs);
  assert.equal(result.probabilities.lightgbm[15][0], null);
  assert.ok(result.validPoints > 0 && result.validPoints < result.totalPoints);
  assert.ok(result.firstValidMs !== null && result.firstValidMs > firstRawMs);
  assert.equal(result.lastValidMs, c.issueMs);
  let countedValid = 0;
  for (let i = 0; i < result.times.length; i++) {
    const values = ONSET_MODEL_NAMES.flatMap((model) =>
      ONSET_HORIZONS.map((horizon) => result.probabilities[model][horizon][i]),
    );
    const nonNull = values.filter((v) => v !== null);
    assert.ok(nonNull.length === 0 || nonNull.length === values.length, "point is all-or-nothing");
    if (nonNull.length === values.length) countedValid++;
    if (result.times[i] < result.firstValidMs!) assert.equal(nonNull.length, 0);
  }
  assert.equal(countedValid, result.validPoints);

  // Deterministic for equal inputs.
  assert.deepEqual(buildOnsetHistory(base), result);

  // Custom grid: 3 h at 30-minute steps -> 7 aligned points, same newest probabilities.
  const short = buildOnsetHistory({ ...base, hours: 3, stepMinutes: 30 });
  assert.equal(short.totalPoints, 7);
  assert.equal(short.times.length, 7);
  assert.equal(short.fromMs, c.issueMs - 3 * 3600 * 1000);
  assert.equal(short.times[6], c.issueMs);
  for (let i = 1; i < short.times.length; i++) {
    assert.equal(short.times[i] - short.times[i - 1], 30 * 60_000);
  }
  assert.equal(short.probabilities.lightgbm[60][6], result.probabilities.lightgbm[60][lastIndex]);
  assert.ok(short.validPoints >= 1);
});

test("onset history emits null (not 0) when inputs are incomplete or invalid", () => {
  const c = fixture.liveCase;
  const noBxRaws = rawRowsFromGolden(c.rawRows, true).map((row) => ({
    ...row,
    bx_gsm: Number.NaN,
  }));
  const noBx = buildOnsetHistory({
    data: {
      source: "SOLAR1",
      fallbackUsed: false,
      rawRows: noBxRaws,
      referenceMs: c.rangeEndMs,
      ignoredForbiddenRows: 0,
    },
    models,
    hours: 3,
    stepMinutes: 30,
  });
  assert.equal(noBx.validPoints, 0);
  assert.equal(noBx.firstValidMs, null);
  assert.equal(noBx.lastValidMs, null);
  for (const model of ONSET_MODEL_NAMES) {
    for (const horizon of ONSET_HORIZONS) {
      const values = noBx.probabilities[model][horizon];
      assert.equal(values.length, noBx.times.length);
      assert.ok(values.every((value) => value === null), `${model}/h${horizon} null not 0`);
    }
  }

  // Issue times must be aligned to whole UTC minutes.
  assert.throws(
    () =>
      buildOnsetHistory({
        data: liveData(c.rawRows, c.rangeEndMs),
        models,
        issueMs: c.issueMs + 1,
      }),
    /ganze UTC-Minute/,
  );
});
