import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ONSET_HORIZONS,
  ONSET_MODEL_NAMES,
  type OnsetHorizon,
  type OnsetModelName,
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
  buildSubstormOnsetStatus,
  type OnsetLiveData,
  type SubstormOnsetStatus,
} from "../src/lib/substorm-onset.ts";
import {
  buildOnsetHistory,
  sliceOnsetHistory,
  type OnsetHistoryDiagnostic,
  type OnsetHistoryResult,
} from "../src/lib/substorm-onset-history.ts";
import {
  ONSET_ARCHIVE_MAX_RECORDS,
  ONSET_ARCHIVE_SCHEMA,
  appendOnsetArchive,
  buildOnsetArchiveRecord,
  emptyOnsetArchive,
  parseOnsetArchive,
  serializeOnsetArchive,
  type OnsetArchive,
  type OnsetArchiveRecord,
} from "../src/lib/substorm-onset-archive.ts";
import {
  ONSET_ARCHIVE_MAX_GAP_MS,
  chartViewFromArchive,
  chartViewFromHistory,
  dailyArchiveSummary,
  gapReasonText,
  seriesHighlight,
  sourceSwitchCount,
  summarizeGaps,
  visibleModels,
  type OnsetSeriesPoint,
} from "../src/lib/substorm-onset-series.ts";
import { buildOnsetSummary } from "../src/lib/substorm-onset-summary.ts";
import {
  activityLevelFor,
  archiveCoverage,
  buildOnsetMonitoring,
  onsetCalibrationChecks,
  onsetRevisionStats,
} from "../src/lib/substorm-onset-monitoring.ts";
import {
  alCoverageComplete,
  emptyOnsetVerification,
  evaluateOnsetArchive,
  findAlOnsets,
  onsetVerificationMetrics,
  parseOnsetVerification,
} from "../src/lib/substorm-onset-verification.ts";

const MINUTE_MS = 60_000;

/* -------------------------------------------------------------------------- */
/* Fixtures                                                                    */
/* -------------------------------------------------------------------------- */

const MODEL_DIR = new URL("../public/models/substorm-onset/", import.meta.url);
const manifestText = readFileSync(new URL("live_models.json", MODEL_DIR), "utf8");
const manifest = parseOnsetManifest(manifestText) as OnsetModelManifest;
const fileTexts = new Map<string, string>([
  ["live_models.json", manifestText],
  ...[...new Set(
    ONSET_MODEL_NAMES.flatMap((model) =>
      ONSET_HORIZONS.map((h) => manifest.models[model].horizons[String(h)].model_file),
    ),
  )].map((name) => [name, readFileSync(new URL(name, MODEL_DIR), "utf8")] as const),
]);
const models: OnsetModelSet = parseOnsetModelBundle(manifestText, fileTexts);

const holdoutRaw = JSON.parse(
  readFileSync(new URL("../public/data/onset-holdout.json", import.meta.url), "utf8"),
) as { evaluation: { positiveRates: Record<string, number> } };
const baseRates = {
  15: holdoutRaw.evaluation.positiveRates["15"],
  30: holdoutRaw.evaluation.positiveRates["30"],
  60: holdoutRaw.evaluation.positiveRates["60"],
} as Record<OnsetHorizon, number>;

const fixture = JSON.parse(
  readFileSync(new URL("./fixtures/substormOnsetGolden.json", import.meta.url), "utf8"),
) as {
  liveCase: {
    issueMs: number;
    rangeEndMs: number;
    rawRows: Array<Record<string, number | null>>;
  };
};

function finiteOrNaN(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) ? value : Number.NaN;
}

function goldenLiveData(): OnsetLiveData {
  const rows: OnsetRawRow[] = fixture.liveCase.rawRows.map((row) => {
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
      vx: Number.isFinite(vxGse) ? vxGse : Number.isFinite(speed) ? -speed : Number.NaN,
      pressure:
        Number.isFinite(density) && Number.isFinite(speed)
          ? 2.0e-6 * density * speed * speed
          : Number.NaN,
    };
  });
  return {
    source: "SOLAR1",
    fallbackUsed: false,
    rawRows: rows,
    referenceMs: fixture.liveCase.rangeEndMs,
    ignoredForbiddenRows: 0,
  };
}

function goldenStatus(): SubstormOnsetStatus {
  return buildSubstormOnsetStatus({
    data: goldenLiveData(),
    models,
    modelState: "ready",
    nowMs: fixture.liveCase.issueMs,
  });
}

function thresholdsFor(model: OnsetModelName, horizon: OnsetHorizon) {
  return { ...manifest.models[model].horizons[String(horizon)].thresholds };
}

function makePreds(
  lightgbm: Record<OnsetHorizon, number>,
  xgboost: Record<OnsetHorizon, number>,
): OnsetModelPredictions {
  const out = {
    lightgbm: {},
    xgboost: {},
  } as unknown as OnsetModelPredictions;
  for (const horizon of ONSET_HORIZONS) {
    out.lightgbm[horizon] = {
      raw: 0,
      probability: lightgbm[horizon],
      thresholds: thresholdsFor("lightgbm", horizon),
    };
    out.xgboost[horizon] = {
      raw: 0,
      probability: xgboost[horizon],
      thresholds: thresholdsFor("xgboost", horizon),
    };
  }
  return out;
}

function makeArchiveRecord(
  tMs: number,
  overrides: Partial<OnsetArchiveRecord> = {},
): OnsetArchiveRecord {
  const base: OnsetArchiveRecord = {
    t: new Date(tMs).toISOString(),
    s: "ok",
    src: "SOLAR1",
    age: 3,
    q: [1, 1, 1, 0],
    p: [0.02, 0.05, 0.12, 0.03, 0.04, 0.1],
    x: [4, 1, -580, 1.1, 11_000_000],
  };
  return { ...base, ...overrides };
}

function makeHistory(
  times: number[],
  values: {
    lightgbm: Record<OnsetHorizon, Array<number | null>>;
    xgboost: Record<OnsetHorizon, Array<number | null>>;
  },
  diagnostics?: OnsetHistoryDiagnostic[],
): OnsetHistoryResult {
  const diags: OnsetHistoryDiagnostic[] =
    diagnostics ??
    times.map(() => ({
      state: "ok" as const,
      rawCoverage120: 1,
      imfValidFrac120: 1,
      plasmaValidFrac120: 1,
      tailGapMinutes: 0,
    }));
  let validPoints = 0;
  let firstValidMs: number | null = null;
  let lastValidMs: number | null = null;
  for (let i = 0; i < times.length; i++) {
    if (diags[i].state === "ok" && values.lightgbm[15][i] !== null) {
      validPoints++;
      if (firstValidMs === null) firstValidMs = times[i];
      lastValidMs = times[i];
    }
  }
  return {
    issueMs: times[times.length - 1],
    fromMs: times[0],
    toMs: times[times.length - 1],
    hours: (times[times.length - 1] - times[0]) / 3_600_000,
    stepMinutes: 15,
    times,
    probabilities: values,
    diagnostics: diags,
    validPoints,
    totalPoints: times.length,
    firstValidMs,
    lastValidMs,
  };
}

/* -------------------------------------------------------------------------- */
/* Archive: build, parse, append, dedupe, prune, cap                           */
/* -------------------------------------------------------------------------- */

test("archive records contain derived values only and parse as strict schema", () => {
  const status = goldenStatus();
  assert.equal(status.status, "ok");
  const nowMs = status.issueMs as number;
  const record = buildOnsetArchiveRecord(status, nowMs);
  assert.equal(record.t, new Date(nowMs).toISOString());
  assert.equal(record.s, "ok");
  assert.equal(record.src, "SOLAR1");
  assert.ok(record.p && record.p.length === 6);
  const expectedOrder = [
    ["lightgbm", 15],
    ["lightgbm", 30],
    ["lightgbm", 60],
    ["xgboost", 15],
    ["xgboost", 30],
    ["xgboost", 60],
  ] as const;
  expectedOrder.forEach(([model, horizon], index) => {
    const value = status.probabilities![model][horizon].probability;
    assert.equal(record.p![index], Math.round(value * 1e6) / 1e6);
  });
  assert.equal(record.x?.length, 5);
  // Inputs are stored rounded (2/2/1/2/0 decimals); probabilities to 6 decimals.
  assert.equal(
    record.x?.[0],
    Math.round((status.inputsContext?.btLast as number) * 100) / 100,
  );
  assert.equal(
    record.x?.[1],
    Math.round((status.inputsContext?.bzLast as number) * 100) / 100,
  );
  assert.equal(record.q[3], status.quality?.tailGapMinutes);

  const serialized = serializeOnsetArchive({
    schema: ONSET_ARCHIVE_SCHEMA,
    updatedAt: new Date(nowMs).toISOString(),
    retainedDays: 32,
    records: [record],
  });
  const parsed = parseOnsetArchive(serialized);
  assert.equal(parsed.records.length, 1);
  assert.deepEqual(parsed.records[0], record);
  // No raw SWPC rows or keys leak into the archive record.
  assert.doesNotMatch(serialized, /rawRows|proton_|time_tag|bx_gsm|temperature/);

  // Non-ok statuses never carry probabilities.
  const staleStatus: SubstormOnsetStatus = {
    ...status,
    status: "stale",
    probabilities: null,
    headline: "Keine Aussage – SWPC-Daten veraltet",
  };
  const staleRecord = buildOnsetArchiveRecord(staleStatus, nowMs + 20 * MINUTE_MS);
  assert.equal(staleRecord.s, "stale");
  assert.equal(staleRecord.p, null);
  assert.equal(staleRecord.src, "SOLAR1");

  assert.throws(() => parseOnsetArchive({ schema: "other/1", records: [] }), /nicht unterstützt/);
  assert.throws(() => parseOnsetArchive("kein json"), /kein gültiges JSON/);
  assert.throws(
    () =>
      parseOnsetArchive({
        schema: ONSET_ARCHIVE_SCHEMA,
        records: [{ t: "2026-12-25T12:00:00Z", s: "ok", src: "SOLAR1", age: 1, q: [1, 1, 1, 0], p: [1.2, 0, 0, 0, 0, 0] }],
      }),
    /außerhalb \[0, 1\]/,
  );
  assert.throws(
    () =>
      parseOnsetArchive({
        schema: ONSET_ARCHIVE_SCHEMA,
        records: [{ t: "2026-12-25T12:00:00Z", s: "ok", src: "SOLAR1", age: 1, q: [1, 1, 1], p: null }],
      }),
    /erwartet 4 Werte/,
  );
  // A non-ok status with probabilities in a malformed file is scrubbed to null.
  const scrubbed = parseOnsetArchive({
    schema: ONSET_ARCHIVE_SCHEMA,
    records: [
      {
        t: "2026-12-25T12:00:00Z",
        s: "incomplete",
        src: "SOLAR1",
        age: 2,
        q: [0.4, 1, 1, 0],
        p: [0.2, 0.2, 0.2, 0.2, 0.2, 0.2],
      },
    ],
  });
  assert.equal(scrubbed.records[0].s, "incomplete");
  assert.equal(scrubbed.records[0].p, null);
});

test("archive append deduplicates, replaces non-ok with ok, prunes old records and caps size", () => {
  const t0 = Date.UTC(2026, 11, 1, 12, 0, 0);
  const empty = emptyOnsetArchive();
  const first = makeArchiveRecord(t0);
  const added = appendOnsetArchive(empty, first, { nowMs: t0 });
  assert.equal(added.changed, true);
  assert.equal(added.added, true);
  assert.equal(added.archive.records.length, 1);

  // Same issue time with a non-ok result does not overwrite the first valid forecast.
  const duplicateIgnored = appendOnsetArchive(
    added.archive,
    makeArchiveRecord(t0, { s: "stale", p: null, age: 20 }),
    { nowMs: t0 + MINUTE_MS },
  );
  assert.equal(duplicateIgnored.changed, false);
  assert.equal(duplicateIgnored.archive.records[0].s, "ok");
  assert.equal(duplicateIgnored.archive.records[0].age, 3);

  // A later valid forecast for the same issue minute replaces an earlier non-ok record.
  const t1 = t0 + 15 * MINUTE_MS;
  const withNonOk = appendOnsetArchive(
    added.archive,
    makeArchiveRecord(t1, { s: "incomplete", p: null, q: [0.4, 1, 1, 0] }),
    { nowMs: t1 },
  );
  assert.equal(withNonOk.archive.records.length, 2);
  const replaced = appendOnsetArchive(
    withNonOk.archive,
    makeArchiveRecord(t1, { p: [0.11, 0.12, 0.13, 0.14, 0.15, 0.16] }),
    { nowMs: t1 + MINUTE_MS },
  );
  assert.equal(replaced.changed, true);
  assert.equal(replaced.replaced, true);
  assert.equal(replaced.archive.records.length, 2);
  assert.equal(replaced.archive.records[1].s, "ok");
  assert.deepEqual(replaced.archive.records[1].p, [0.11, 0.12, 0.13, 0.14, 0.15, 0.16]);

  // A second valid forecast for the same issue minute is ignored.
  const secondOkIgnored = appendOnsetArchive(
    replaced.archive,
    makeArchiveRecord(t1, { p: [0.9, 0.9, 0.9, 0.9, 0.9, 0.9] }),
    { nowMs: t1 + 2 * MINUTE_MS },
  );
  assert.equal(secondOkIgnored.changed, false);
  assert.deepEqual(secondOkIgnored.archive.records[1].p, [0.11, 0.12, 0.13, 0.14, 0.15, 0.16]);

  // Records older than retainedDays are pruned relative to nowMs.
  const old = appendOnsetArchive(
    replaced.archive,
    makeArchiveRecord(t0 + 33 * 86_400_000),
    { nowMs: t0 + 33 * 86_400_000, retainDays: 32 },
  );
  assert.equal(old.changed, true);
  assert.equal(old.archive.records.length, 1);
  assert.equal(old.archive.records[0].t, new Date(t0 + 33 * 86_400_000).toISOString());

  // Hard cap keeps only the newest records.
  const many: OnsetArchiveRecord[] = [];
  for (let i = 0; i < ONSET_ARCHIVE_MAX_RECORDS + 5; i++) {
    many.push(makeArchiveRecord(t0 + i * MINUTE_MS));
  }
  const capped = appendOnsetArchive(
    { ...emptyOnsetArchive(), records: many },
    makeArchiveRecord(t0 + (ONSET_ARCHIVE_MAX_RECORDS + 5) * MINUTE_MS),
    { nowMs: t0 + (ONSET_ARCHIVE_MAX_RECORDS + 6) * MINUTE_MS },
  );
  assert.equal(capped.archive.records.length, ONSET_ARCHIVE_MAX_RECORDS);
  assert.equal(
    capped.archive.records[capped.archive.records.length - 1].t,
    new Date(t0 + (ONSET_ARCHIVE_MAX_RECORDS + 5) * MINUTE_MS).toISOString(),
  );
  assert.equal(
    capped.archive.records[0].t,
    new Date(t0 + 6 * MINUTE_MS).toISOString(),
  );
});

/* -------------------------------------------------------------------------- */
/* Series, gaps, source changes, slicing, highlighting, daily summary          */
/* -------------------------------------------------------------------------- */

test("chart views, gaps, source changes and daily summaries stay truthful", () => {
  // Base 23:00 UTC so the records cross midnight (UTC day summary).
  const base = Date.UTC(2026, 11, 24, 23, 0, 0);
  const records: OnsetArchiveRecord[] = [
    makeArchiveRecord(base, { p: [0.01, 0.02, 0.03, 0.04, 0.05, 0.06] }),
    makeArchiveRecord(base + 15 * MINUTE_MS, { p: [0.1, 0.2, 0.3, 0.15, 0.25, 0.35] }),
    makeArchiveRecord(base + 80 * MINUTE_MS, {
      s: "stale",
      p: null,
      age: 22,
      q: [0.8, 1, 1, 22],
    }),
    makeArchiveRecord(base + 95 * MINUTE_MS, {
      src: "ACE",
      p: [0.07, 0.08, 0.09, 0.1, 0.11, 0.4],
    }),
    makeArchiveRecord(base + 110 * MINUTE_MS, {
      src: "ACE",
      p: [0.2, 0.21, 0.22, 0.23, 0.24, 0.25],
    }),
  ];
  const archive: OnsetArchive = {
    schema: ONSET_ARCHIVE_SCHEMA,
    updatedAt: new Date(base + 110 * MINUTE_MS).toISOString(),
    retainedDays: 32,
    records,
  };
  const endMs = base + 24 * 60 * MINUTE_MS;
  const view = chartViewFromArchive(archive, { days: 1, endMs });
  assert.equal(view.mode, "archive");
  assert.equal(view.totalPoints, 5);
  assert.equal(view.validPoints, 4);
  assert.equal(view.points[0].t, base);
  assert.equal(view.points[2].state, "stale");
  assert.equal(view.points[2].probabilities.lightgbm[15], null);
  // Order of ONSET_ARCHIVE_SERIES: L15, L30, L60, X15, X30, X60.
  assert.equal(view.points[1].probabilities.lightgbm[15], 0.1);
  assert.equal(view.points[1].probabilities.lightgbm[60], 0.3);
  assert.equal(view.points[1].probabilities.xgboost[60], 0.35);
  assert.equal(view.maxGapMs, ONSET_ARCHIVE_MAX_GAP_MS);
  assert.equal(view.stepMinutes, null);
  assert.equal(sourceSwitchCount(view.points), 1);
  assert.equal(view.sourceSegments.length, 2);
  assert.equal(view.sourceSegments[0].source, "SOLAR1");
  assert.equal(view.sourceSegments[1].source, "ACE");
  assert.match(gapReasonText(view.points[2]), /Datenalter 22 min/);

  const gaps = summarizeGaps(view.points);
  assert.equal(gaps.total, 1);
  assert.equal(gaps.stale, 1);
  assert.equal(gaps.noHistory, 0);

  assert.deepEqual(visibleModels("both"), ["lightgbm", "xgboost"]);
  assert.deepEqual(visibleModels("xgboost"), ["xgboost"]);

  const highlight = seriesHighlight(view, [60], "both");
  assert.ok(highlight.max);
  assert.equal(highlight.max!.value, 0.4);
  assert.equal(highlight.max!.horizon, 60);
  assert.equal(highlight.max!.model, "xgboost");
  assert.equal(highlight.max!.t, base + 95 * MINUTE_MS);
  const noVisible = seriesHighlight(view, [15, 30, 60], "lightgbm");
  assert.equal(noVisible.max!.value, 0.3);
  assert.equal(noVisible.max!.t, base + 15 * MINUTE_MS);

  // Multi-day window and per-UTC-day summary (base is 22:00 UTC, crosses midnight).
  const weekEnd = base + 7 * 86_400_000;
  const weekView = chartViewFromArchive(archive, { days: 7, endMs: weekEnd });
  assert.equal(weekView.totalPoints, 5);
  const daily = dailyArchiveSummary(weekView, [15, 30, 60], "both");
  assert.equal(daily.length, 2);
  assert.equal(daily[0].dateKey, "2026-12-24");
  assert.equal(daily[0].records, 2);
  assert.equal(daily[0].valid, 2);
  assert.equal(daily[0].gaps, 0);
  assert.equal(daily[0].max!.value, 0.35);
  assert.equal(daily[0].max!.t, base + 15 * MINUTE_MS);
  assert.equal(daily[1].dateKey, "2026-12-25");
  assert.equal(daily[1].records, 3);
  assert.equal(daily[1].valid, 2);
  assert.equal(daily[1].gaps, 1);
  assert.equal(daily[1].max!.value, 0.4);
  assert.equal(daily[1].max!.t, base + 95 * MINUTE_MS);
  const dailyX = dailyArchiveSummary(weekView, [15], "xgboost");
  assert.equal(dailyX[0].max!.value, 0.15);
  assert.equal(dailyX[1].max!.value, 0.23);

  // Archive view respects the selected window: records outside 24 h are excluded.
  const lateEnd = base + 3 * 86_400_000;
  const lateView = chartViewFromArchive(archive, { days: 1, endMs: lateEnd });
  assert.equal(lateView.totalPoints, 0);
  assert.equal(lateView.validPoints, 0);
  assert.ok(gapReasonText(view.points[2]).length > 0);

  // Unparseable timestamps or missing p stay gaps, never zeros.
  const emptyView = chartViewFromArchive(emptyOnsetArchive(), { days: 1, endMs: base });
  assert.equal(emptyView.totalPoints, 0);
  assert.equal(seriesHighlight(emptyView, [60], "both").max, null);
});

test("reconstructed history slices to 6/12/24 h without changing values or gaps", () => {
  const data = goldenLiveData();
  const history = buildOnsetHistory({ data, models });
  assert.equal(history.totalPoints, 97);
  assert.ok(history.validPoints > 0);
  assert.ok(history.validPoints < history.totalPoints);
  assert.equal(history.diagnostics[0].state, "no_history");
  assert.equal(history.probabilities.lightgbm[60][0], null);

  const view24 = chartViewFromHistory(history, { hours: 24, source: "SOLAR1" });
  assert.equal(view24.mode, "reconstructed");
  assert.equal(view24.totalPoints, 97);
  assert.equal(view24.validPoints, history.validPoints);
  assert.equal(view24.maxGapMs, null);
  assert.equal(view24.stepMinutes, 15);
  assert.equal(view24.sourceSegments.length, 1);
  assert.equal(view24.sourceSegments[0].source, "SOLAR1");
  assert.equal(view24.points[0].state, "no_history");
  assert.match(gapReasonText(view24.points[0]), /Vorgeschichte/);

  const view6 = chartViewFromHistory(history, { hours: 6, source: "SOLAR1" });
  assert.equal(view6.totalPoints, 25);
  assert.equal(view6.fromMs, history.times[97 - 25]);
  assert.equal(view6.toMs, history.toMs);
  const lastIndex = 96;
  assert.equal(
    view6.points[24].probabilities.lightgbm[60],
    history.probabilities.lightgbm[60][lastIndex],
  );
  assert.equal(view6.points[24].t, history.times[lastIndex]);
  assert.deepEqual(
    view6.points.map((p) => p.t),
    history.times.slice(72),
  );

  const sliced = sliceOnsetHistory(history, 12);
  assert.equal(sliced.totalPoints, 49);
  assert.equal(sliced.times[48], history.times[96]);
  assert.deepEqual(
    sliced.probabilities.xgboost[30],
    history.probabilities.xgboost[30].slice(48),
  );
  assert.deepEqual(sliced.diagnostics, history.diagnostics.slice(48));
  assert.equal(sliced.validPoints, view6.validPoints + (view24.validPoints - view6.validPoints));
  assert.throws(() => sliceOnsetHistory(history, 0), /positiv/);
  const view12 = chartViewFromHistory(history, { hours: 12, source: "SOLAR1" });
  assert.equal(view12.totalPoints, 49);
  assert.equal(view12.validPoints, sliced.validPoints);
});

/* -------------------------------------------------------------------------- */
/* Summary: base rate, provisional thresholds, trend, 24 h max, agreement      */
/* -------------------------------------------------------------------------- */

test("summary verdicts, base rates, trend, 24 h maximum and agreement", () => {
  assert.ok(baseRates[15] > 0.04 && baseRates[15] < 0.06);
  assert.ok(baseRates[30] > baseRates[15]);
  assert.ok(baseRates[60] > baseRates[30]);

  const th = (model: OnsetModelName, h: OnsetHorizon) =>
    thresholdsFor(model, h).alarm_budget_5pct;
  const lowLByHorizon: Record<OnsetHorizon, number> = {
    15: th("lightgbm", 15) * 0.5,
    30: th("lightgbm", 30) * 0.5,
    60: th("lightgbm", 60) * 0.5,
  };
  const lowXByHorizon: Record<OnsetHorizon, number> = {
    15: th("xgboost", 15) * 0.5,
    30: th("xgboost", 30) * 0.5,
    60: th("xgboost", 60) * 0.5,
  };
  const highLByHorizon: Record<OnsetHorizon, number> = {
    15: th("lightgbm", 15) * 1.5,
    30: th("lightgbm", 30) * 1.5,
    60: th("lightgbm", 60) * 1.5,
  };
  const highXByHorizon: Record<OnsetHorizon, number> = {
    15: th("xgboost", 15) * 1.5,
    30: th("xgboost", 30) * 1.5,
    60: th("xgboost", 60) * 1.5,
  };

  // Both models clearly below threshold -> under.
  const under = buildOnsetSummary({
    probabilities: makePreds(lowLByHorizon, lowXByHorizon),
    history: null,
    baseRates,
  });
  assert.equal(under.overall, "under");
  for (const h of ONSET_HORIZONS) {
    assert.equal(under.horizons[h].verdict, "under");
    assert.equal(under.horizons[h].baseRate, baseRates[h]);
    assert.equal(
      under.horizons[h].thresholdLower,
      Math.min(
        under.horizons[h].thresholdLightgbm,
        under.horizons[h].thresholdXgboost,
      ),
    );
    assert.equal(under.horizons[h].min, Math.min(lowLByHorizon[h], lowXByHorizon[h]));
    assert.equal(under.horizons[h].max, Math.max(lowLByHorizon[h], lowXByHorizon[h]));
    assert.equal(under.horizons[h].trendMeanPp, null);
    assert.equal(under.horizons[h].max24h, null);
  }
  assert.equal(under.hasHistory, false);
  assert.ok(under.spreadPpMax !== null && under.spreadPpMax < 1);
  assert.equal(under.agreement, "einig");

  // Exactly one model at/above its threshold -> mixed; overall mixed if no horizon is over.
  const mixed = buildOnsetSummary({
    probabilities: makePreds(
      { 15: highLByHorizon[15], 30: lowLByHorizon[30], 60: lowLByHorizon[60] },
      lowXByHorizon,
    ),
    history: null,
    baseRates,
  });
  assert.equal(mixed.horizons[15].verdict, "mixed");
  assert.equal(mixed.horizons[30].verdict, "under");
  assert.equal(mixed.overall, "mixed");

  // Both models at/above threshold -> over wins over mixed in other horizons.
  const over = buildOnsetSummary({
    probabilities: makePreds(
      { 15: highLByHorizon[15], 30: highLByHorizon[30], 60: lowLByHorizon[60] },
      {
        15: highXByHorizon[15],
        30: lowXByHorizon[30],
        60: lowXByHorizon[60],
      },
    ),
    history: null,
    baseRates,
  });
  assert.equal(over.horizons[15].verdict, "over");
  assert.equal(over.horizons[30].verdict, "mixed");
  assert.equal(over.horizons[60].verdict, "under");
  assert.equal(over.overall, "over");

  // Agreement thresholds: 6 pp spread is "leicht", 20 pp is "uneinig".
  const close = buildOnsetSummary({
    probabilities: makePreds({ 15: 0.05, 30: 0.05, 60: 0.1 }, { 15: 0.11, 30: 0.05, 60: 0.1 }),
    history: null,
    baseRates,
  });
  assert.ok(close.spreadPpMax !== null && Math.abs(close.spreadPpMax - 6) < 1e-9);
  assert.equal(close.agreement, "leicht");
  const wide = buildOnsetSummary({
    probabilities: makePreds({ 15: 0.0, 30: 0.0, 60: 0.0 }, { 15: 0.2, 30: 0.0, 60: 0.0 }),
    history: null,
    baseRates,
  });
  assert.equal(wide.agreement, "uneinig");

  // Golden live case: summary stays consistent with the emitted probabilities.
  const gs = goldenStatus();
  assert.ok(gs.probabilities);
  const goldenSummary = buildOnsetSummary({
    probabilities: gs.probabilities!,
    history: null,
    baseRates,
  });
  for (const h of ONSET_HORIZONS) {
    const hs = goldenSummary.horizons[h];
    assert.equal(hs.lightgbm, gs.probabilities!.lightgbm[h].probability);
    assert.equal(hs.xgboost, gs.probabilities!.xgboost[h].probability);
    assert.ok(hs.min <= hs.mean && hs.mean <= hs.max);
    assert.equal(hs.verdict, "under");
  }

  // Trend and 24 h maximum on a synthetic reconstructed history.
  const end = Date.UTC(2026, 11, 25, 15, 0, 0);
  const times = Array.from({ length: 9 }, (_, i) => end - (8 - i) * 15 * MINUTE_MS);
  const flat = (value: number) => times.map(() => value);
  const lgb60 = [0.1, 0.12, 0.14, 0.18, 0.2, 0.22, 0.24, 0.3, 0.3];
  const xgb60 = [0.1, 0.12, 0.14, 0.18, 0.2, 0.22, 0.24, 0.3, 0.3];
  const history = makeHistory(times, {
    lightgbm: {
      15: flat(0.02),
      30: flat(0.05),
      60: lgb60,
    },
    xgboost: {
      15: flat(0.02),
      30: flat(0.05),
      60: xgb60,
    },
  });
  const preds = makePreds(
    { 15: 0.02, 30: 0.05, 60: 0.3 },
    { 15: 0.02, 30: 0.05, 60: 0.3 },
  );
  const withHistory = buildOnsetSummary({ probabilities: preds, history, baseRates });
  assert.equal(withHistory.hasHistory, true);
  assert.equal(withHistory.validPoints, 9);
  assert.equal(withHistory.totalPoints, 9);
  // 60 min earlier is 4 grid steps before the current point (mean 0.20 vs 0.30).
  assert.ok(withHistory.horizons[60].trendMeanPp !== null);
  assert.ok(Math.abs(withHistory.horizons[60].trendMeanPp! - 10) < 1e-9);
  assert.equal(withHistory.horizons[60].trendDirection, "rising");
  assert.equal(withHistory.horizons[60].max24h, 0.3);
  // Both models tie at 0.30 on the last two points; the earliest maximum time wins.
  assert.equal(withHistory.horizons[60].max24hMs, times[7]);
  assert.equal(withHistory.horizons[60].max24hModel, "lightgbm");

  // Steady when mean changes less than 1 pp; a single xgboost peak sets max24h.
  const steadyValues = [0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.205];
  const steadyHistory = makeHistory(times, {
    lightgbm: { 15: flat(0.02), 30: flat(0.05), 60: steadyValues },
    xgboost: { 15: flat(0.02), 30: flat(0.05), 60: [0.2, 0.2, 0.25, 0.2, 0.2, 0.2, 0.2, 0.2, 0.205] },
  });
  const steadyPreds = makePreds(
    { 15: 0.02, 30: 0.05, 60: 0.205 },
    { 15: 0.02, 30: 0.05, 60: 0.205 },
  );
  const steady = buildOnsetSummary({
    probabilities: steadyPreds,
    history: steadyHistory,
    baseRates,
  });
  assert.ok(steady.horizons[60].trendMeanPp !== null);
  assert.ok(Math.abs(steady.horizons[60].trendMeanPp!) < 1);
  assert.equal(steady.horizons[60].trendDirection, "steady");
  assert.equal(steady.horizons[60].max24h, 0.25);
  assert.equal(steady.horizons[60].max24hMs, times[2]);
  assert.equal(steady.horizons[60].max24hModel, "xgboost");
});

/* -------------------------------------------------------------------------- */
/* Monitoring: coverage, revisions, calibration range, activity, sanity flags  */
/* -------------------------------------------------------------------------- */

test("monitoring reports coverage, revisions, calibration range and input flags", () => {
  const status = goldenStatus();
  const data = goldenLiveData();
  const history = buildOnsetHistory({ data, models });
  const nowMs = (status.issueMs as number) + MINUTE_MS;
  const issue = status.issueMs as number;

  // Archive with two sources, one stale record, one revision candidate at issue time.
  const archive: OnsetArchive = {
    schema: ONSET_ARCHIVE_SCHEMA,
    updatedAt: new Date(issue).toISOString(),
    retainedDays: 32,
    records: [
      makeArchiveRecord(issue - 60 * MINUTE_MS, { src: "SOLAR1" }),
      makeArchiveRecord(issue - 45 * MINUTE_MS, {
        src: "SOLAR1",
        s: "stale",
        p: null,
        age: 25,
        q: [0.2, 1, 1, 25],
      }),
      makeArchiveRecord(issue - 2 * MINUTE_MS, {
        src: "ACE",
        age: 1,
        p: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5],
      }),
    ],
  };

  const cov1 = archiveCoverage(archive, 1, nowMs);
  assert.equal(cov1.records, 3);
  assert.equal(cov1.okRecords, 2);
  assert.equal(cov1.expectedSlots, 96);
  assert.equal(cov1.missingSlots, 93);
  assert.deepEqual(cov1.sources, ["ACE", "SOLAR1"]);
  assert.equal(cov1.sourceSwitches, 1);
  assert.deepEqual(cov1.statusCounts, { ok: 2, stale: 1 });
  assert.equal(cov1.minRawCoverage, 0.2);
  assert.ok(cov1.meanDataAgeMinutes !== null && Math.abs(cov1.meanDataAgeMinutes - 29 / 3) < 1e-9);
  assert.equal(archiveCoverage(null, 7, nowMs).records, 0);
  assert.equal(archiveCoverage(null, 7, nowMs).expectedSlots, 672);

  const rev = onsetRevisionStats(archive, history);
  // The records 60 min before issue and 2 min before issue both fall near grid points.
  assert.equal(rev.matchedRecords, 2);
  assert.equal(rev.valuesCompared, 12);
  assert.ok(rev.meanAbsDiffPp !== null && rev.maxAbsDiffPp !== null);
  assert.ok(rev.maxAbsDiffPp! > rev.meanAbsDiffPp! - 1e-9);
  assert.ok(rev.maxAbsDiffPp! > 20);
  // An archive outside the reconstructed window yields no comparison.
  const noOverlap = onsetRevisionStats(
    { ...archive, records: [makeArchiveRecord(issue - 48 * 3_600_000)] },
    history,
  );
  assert.equal(noOverlap.matchedRecords, 0);
  assert.equal(noOverlap.meanAbsDiffPp, null);

  const checks = onsetCalibrationChecks(status.probabilities, models);
  assert.equal(checks.length, 6);
  for (const check of checks) {
    assert.ok(check.scoreMin <= check.scoreMax);
    const outside = check.raw < check.scoreMin - 1e-9 || check.raw > check.scoreMax + 1e-9;
    assert.equal(check.outOfRange, outside);
  }
  assert.equal(onsetCalibrationChecks(null, models).length, 0);

  assert.equal(activityLevelFor(5, [10, 20]), "ruhig");
  assert.equal(activityLevelFor(10, [10, 20]), "mittel");
  assert.equal(activityLevelFor(20, [10, 20]), "aktiv");
  assert.equal(activityLevelFor(null, [10, 20]), null);
  assert.equal(activityLevelFor(5, null), null);

  const monitoring = buildOnsetMonitoring({
    archive,
    reconstructed: history,
    status,
    models,
    verification: null,
    nowMs,
  });
  assert.equal(monitoring.archiveAvailable, true);
  assert.equal(monitoring.coverage24h.okRecords, 2);
  assert.equal(monitoring.coverage7d.records, 3);
  assert.equal(monitoring.coverage30d.records, 3);
  assert.equal(monitoring.revision.matchedRecords, 2);
  assert.equal(monitoring.calibrationChecks.length, 6);
  assert.ok(monitoring.activityLevel === "ruhig" || monitoring.activityLevel === "mittel" || monitoring.activityLevel === "aktiv");
  assert.ok(monitoring.archiveMean24h[60] !== null);
  assert.ok(monitoring.inputs !== null);
  assert.deepEqual(monitoring.inputFlags, []);

  // Implausible inputs are flagged; missing models/archive/verification stay explicit.
  const badStatus: SubstormOnsetStatus = {
    ...status,
    inputsContext: {
      btLast: -2,
      bzLast: 150,
      vxLast: 100,
      densityLast: 250,
      newell60: 0,
    },
  };
  const bad = buildOnsetMonitoring({
    archive: null,
    archiveUnavailable: true,
    reconstructed: null,
    status: badStatus,
    models,
    verification: emptyOnsetVerification({
      generatedAt: new Date(nowMs).toISOString(),
      status: "no_archive",
      description: "test",
    }),
    nowMs,
  });
  assert.equal(bad.archiveAvailable, false);
  assert.equal(bad.archiveUnavailable, true);
  assert.equal(bad.coverage24h.records, 0);
  assert.equal(bad.calibrationOutOfRange, bad.calibrationChecks.filter((c) => c.outOfRange).length);
  assert.ok(bad.inputFlags.length >= 4);
  assert.match(bad.inputFlags.join("; "), /Geschwindigkeit/);
  assert.match(bad.inputFlags.join("; "), /Dichte/);
  assert.match(bad.inputFlags.join("; "), /Bz/);
  assert.match(bad.inputFlags.join("; "), /Bt negativ/);
  assert.equal(bad.verificationStatus, "no_archive");
});

/* -------------------------------------------------------------------------- */
/* AL verification: onset criteria, coverage, labels, statuses, parser        */
/* -------------------------------------------------------------------------- */

test("AL onset detection, coverage check and archive evaluation", () => {
  const t0 = Date.UTC(2026, 12, 1, 0, 0, 0);
  // 75 one-minute samples with two valid onsets 35 min apart (outside the 30-min refractory).
  const n = 75;
  const times = Array.from({ length: n }, (_, i) => t0 + i * MINUTE_MS);
  const al = new Array<number>(n).fill(0);
  al[5] = 0;
  al[6] = -20;
  al[7] = -40;
  al[8] = -60;
  for (let i = 9; i <= 34; i++) al[i] = -120;
  al[40] = 0;
  al[41] = -20;
  al[42] = -40;
  al[43] = -60;
  for (let i = 44; i <= 69; i++) al[i] = -120;
  const onsets = findAlOnsets(times, al);
  assert.deepEqual(onsets, [times[5], times[40]]);

  // Pure threshold changes: drop too small for -100 mean, or missing samples, are rejected.
  const weak = new Array<number>(n).fill(0);
  weak[5] = 0;
  weak[6] = -20;
  weak[7] = -40;
  weak[8] = -60;
  for (let i = 9; i <= 34; i++) weak[i] = -80;
  assert.deepEqual(findAlOnsets(times, weak), []);
  const withNaN = [...al];
  withNaN[10] = Number.NaN;
  assert.deepEqual(findAlOnsets(times, withNaN), [times[40]]);
  // Refractory: a second drop 20 min later is suppressed.
  const close = new Array<number>(n).fill(0);
  close[5] = 0;
  close[6] = -20;
  close[7] = -40;
  close[8] = -60;
  for (let i = 9; i <= 34; i++) close[i] = -120;
  close[25] = 0;
  close[26] = -20;
  close[27] = -40;
  close[28] = -60;
  for (let i = 29; i <= 54; i++) close[i] = -120;
  assert.deepEqual(findAlOnsets(times, close), [times[5]]);

  // Coverage: complete range passes, gaps over 10 min and missing tails fail.
  const minuteTimes = Array.from({ length: 161 }, (_, i) => t0 + i * MINUTE_MS);
  assert.equal(alCoverageComplete(minuteTimes, t0, t0 + 150 * MINUTE_MS), true);
  assert.equal(alCoverageComplete([], t0, t0 + 150 * MINUTE_MS), false);
  assert.equal(alCoverageComplete(minuteTimes.slice(0, 100), t0, t0 + 150 * MINUTE_MS), false);
  const withGap = minuteTimes.filter((t) => t < t0 + 50 * MINUTE_MS || t > t0 + 62 * MINUTE_MS);
  assert.equal(alCoverageComplete(withGap, t0, t0 + 150 * MINUTE_MS), false);
  // 5 min tail tolerance accepts data ending 4 min before end, rejects 8 min before end.
  const endMs = t0 + 100 * MINUTE_MS;
  assert.equal(alCoverageComplete(minuteTimes, t0, endMs), true);
  assert.equal(
    alCoverageComplete(minuteTimes.filter((t) => t <= endMs - 8 * MINUTE_MS), t0, endMs),
    false,
  );

  // Archive evaluation: 5 issues (0..60 min), AL-covered; onset at +20 min.
  const issue0 = t0 + 10 * MINUTE_MS;
  const alTimes = Array.from({ length: 231 }, (_, i) => t0 + i * MINUTE_MS);
  const onsetList = [issue0 + 20 * MINUTE_MS];
  const thresholds = {
    lightgbm: { 15: 0.05, 30: 0.05, 60: 0.05 },
    xgboost: { 15: 0.05, 30: 0.05, 60: 0.05 },
  } as const;
  const recordTimes = [0, 15, 30, 45, 60].map((m) => issue0 + m * MINUTE_MS);
  const records = recordTimes.map((t, i) =>
    makeArchiveRecord(t, {
      p:
        i === 1
          ? [0.2, 0.2, 0.2, 0.2, 0.2, 0.2]
          : [0.01, 0.01, 0.01, 0.01, 0.01, 0.01],
    }),
  );
  const generatedAt = new Date(t0 + 5 * 3_600_000).toISOString();
  const verification = evaluateOnsetArchive({
    records,
    alTimesMs: alTimes,
    onsetsMs: onsetList,
    thresholds: { lightgbm: { ...thresholds.lightgbm }, xgboost: { ...thresholds.xgboost } },
    generatedAt,
    minimumSamples: 5,
    alYears: [2026],
  });
  assert.equal(verification.schema, "onset-live-verification/1");
  assert.equal(verification.status, "ok");
  assert.deepEqual(verification.counts.evaluatedByHorizon, { 15: 5, 30: 5, 60: 5 });
  assert.equal(verification.counts.observedOnsets, 1);
  assert.deepEqual(verification.observedOnsets, [new Date(issue0 + 20 * MINUTE_MS).toISOString()]);
  assert.equal(verification.archive.records, 5);
  assert.equal(verification.archive.okRecords, 5);

  // Horizon 15 and 30: only issue at +15 min has the onset in [t, t+H).
  // Horizon 60: issues at 0 and +15 min include the onset.
  const m15 = onsetVerificationMetrics(verification, "all", "lightgbm", 15);
  assert.equal(m15.n, 5);
  assert.equal(m15.positives, 1);
  assert.equal(m15.baseRate, 0.2);
  assert.equal(m15.alerts, 1);
  assert.equal(m15.hitRate, 1);
  assert.equal(m15.precision, 1);
  // Brier = (4 * 0.01^2 + (0.2 - 1)^2) / 5 = (0.0004 + 0.64) / 5 = 0.12808
  assert.ok(Math.abs((m15.brier ?? 0) - 0.12808) < 1e-4);
  assert.ok(m15.ece !== null && m15.ece > 0);
  // Horizon 60 sees both onsets as positives (issues at 0 and +15 min), but only the
  // +15 min issue crosses the 5 % threshold, so one alert hits one of two positives.
  const m60 = onsetVerificationMetrics(verification, "all", "lightgbm", 60);
  assert.equal(m60.positives, 2);
  assert.equal(m60.alerts, 1);
  assert.equal(m60.hitRate, 0.5);
  assert.equal(m60.precision, 1);
  const x15 = onsetVerificationMetrics(verification, "all", "xgboost", 15);
  assert.equal(x15.n, 5);
  assert.equal(x15.positives, 1);

  // 7d / 30d windows cover the same samples here.
  for (const windowName of ["7d", "30d"] as const) {
    assert.equal(onsetVerificationMetrics(verification, windowName, "lightgbm", 15).n, 5);
    assert.ok(verification.windows[windowName].from !== null);
  }

  // Too few samples: default minimum is 24.
  const tooFew = evaluateOnsetArchive({
    records,
    alTimesMs: alTimes,
    onsetsMs: onsetList,
    thresholds: { lightgbm: { ...thresholds.lightgbm }, xgboost: { ...thresholds.xgboost } },
    generatedAt,
  });
  assert.equal(tooFew.status, "too_few_samples");
  assert.equal(tooFew.counts.evaluatedByHorizon[15], 5);

  // No OMNI coverage: AL ends before the detection window.
  const uncovered = evaluateOnsetArchive({
    records,
    alTimesMs: alTimes.slice(0, 30),
    onsetsMs: [],
    thresholds: { lightgbm: { ...thresholds.lightgbm }, xgboost: { ...thresholds.xgboost } },
    generatedAt,
  });
  assert.equal(uncovered.status, "no_omni_coverage");
  assert.equal(uncovered.counts.evaluatedByHorizon[15], 0);
  assert.ok(uncovered.counts.skippedCoverage > 0);

  // No archive at all.
  const noArchive = evaluateOnsetArchive({
    records: [makeArchiveRecord(issue0, { s: "stale", p: null })],
    alTimesMs: alTimes,
    onsetsMs: [],
    thresholds: { lightgbm: { ...thresholds.lightgbm }, xgboost: { ...thresholds.xgboost } },
    generatedAt,
  });
  assert.equal(noArchive.status, "no_archive");
  assert.equal(noArchive.archive.okRecords, 0);

  // Parser accepts the generated result and rejects unknown schemas.
  const roundtrip = parseOnsetVerification(JSON.parse(JSON.stringify(verification)));
  assert.ok(roundtrip);
  assert.equal(roundtrip!.status, "ok");
  assert.equal(roundtrip!.observedOnsets.length, 1);
  assert.equal(parseOnsetVerification({ ...verification, schema: "other/1" }), null);
  assert.equal(parseOnsetVerification(null), null);
  assert.equal(parseOnsetVerification({ ...verification, windows: {} }), null);
});

test("public onset verification file is valid and truthful", () => {
  // The workflow updates public/data/onset-verification.json daily, so the status is
  // not fixed. Check that the file is parseable and internally consistent.
  const raw = JSON.parse(
    readFileSync(new URL("../public/data/onset-verification.json", import.meta.url), "utf8"),
  ) as unknown;
  const parsed = parseOnsetVerification(raw);
  assert.ok(parsed);
  const verification = parsed!;
  const horizonCounts = [15, 30, 60].map((h) =>
    verification.counts.evaluatedByHorizon[h as 15 | 30 | 60],
  );
  if (verification.status === "no_archive") {
    assert.equal(verification.archive.records, 0);
    assert.equal(verification.archive.okRecords, 0);
    assert.equal(verification.counts.observedOnsets, 0);
  }
  if (verification.status === "no_omni_coverage" || verification.status === "no_archive" || verification.status === "omni_unavailable") {
    for (const count of horizonCounts) assert.equal(count, 0);
  }
  if (verification.status === "ok") {
    for (const count of horizonCounts) assert.ok(count >= 24);
  }
  if (verification.status === "too_few_samples") {
    assert.ok(horizonCounts.some((count) => count > 0));
    assert.ok(horizonCounts.some((count) => count < 24));
  }
  assert.ok(verification.archive.okRecords <= verification.archive.records);
  assert.ok(verification.archive.records <= ONSET_ARCHIVE_MAX_RECORDS);
  if (verification.archive.records > 0) {
    assert.ok(
      verification.archive.firstIssue !== null &&
        Number.isFinite(Date.parse(verification.archive.firstIssue)),
    );
    assert.ok(
      verification.archive.lastIssue !== null &&
        Number.isFinite(Date.parse(verification.archive.lastIssue)),
    );
  } else {
    assert.equal(verification.archive.firstIssue, null);
    assert.equal(verification.archive.lastIssue, null);
  }
  assert.equal(verification.counts.observedOnsets, verification.observedOnsets.length);
  for (const iso of verification.observedOnsets) {
    assert.ok(Number.isFinite(Date.parse(iso)));
  }
  for (const name of ["7d", "30d", "all"] as const) {
    for (const count of horizonCounts) {
      assert.ok(Number.isFinite(count));
    }
    assert.ok(verification.windows[name]);
  }
  // No raw data, secrets or SuperMAG rows in the public file.
  const text = JSON.stringify(raw);
  assert.doesNotMatch(text, /SuperMAG|superma|AL_INDEX|token/i);
});
