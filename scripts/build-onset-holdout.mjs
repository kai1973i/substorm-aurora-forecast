#!/usr/bin/env node
/**
 * Extract the frozen one-time Phase-3 holdout and calibration metrics for the
 * substorm-onset tile. Source: data/reports/phase3/phase3_holdout.json in the
 * project substorm-onset-forecast (not part of this public repository). Only
 * aggregated metrics are copied; no raw data, labels or local paths.
 *
 * The script checks the thresholds, reliability summaries and ECE against the
 * frozen manifest public/models/substorm-onset/live_models.json and the report.
 *
 * Run: node scripts/build-onset-holdout.mjs /path/to/phase3_holdout.json
 * Writes public/data/onset-holdout.json.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = process.argv[2];
if (!sourcePath) {
  console.error("Aufruf: node scripts/build-onset-holdout.mjs <phase3_holdout.json>");
  process.exit(1);
}

const report = JSON.parse(readFileSync(resolve(sourcePath), "utf8"));
const manifest = JSON.parse(
  readFileSync(resolve(root, "public/models/substorm-onset/live_models.json"), "utf8"),
);

const MODELS = ["lightgbm", "xgboost"];
const HORIZONS = ["15", "30", "60"];
const POINTS = ["tss_optimal", "alarm_budget_1pct", "alarm_budget_5pct"];
const THRESHOLD_TOL = 1e-12;
const RELIABILITY_TOL = 2e-6;

function fail(message) {
  console.error(`Abbruch: ${message}`);
  process.exit(1);
}

function checkClose(actual, expected, tolerance, label) {
  if (typeof actual !== "number" || typeof expected !== "number") {
    fail(`${label}: Zahl fehlt`);
  }
  if (Math.abs(actual - expected) > tolerance) {
    fail(`${label}: ${actual} != ${expected} (Toleranz ${tolerance})`);
  }
}

function pickOverall(o) {
  return {
    n: o.n,
    positives: o.positives,
    prevalence: o.prevalence,
    tss: o.tss,
    hss: o.hss,
    precision: o.precision,
    recall: o.recall,
    prAuc: o.pr_auc,
    brier: o.brier,
    falseAlarmsPerDay: o.false_alarms_per_day,
    alarmRate: o.alarm_rate,
  };
}

const holdoutRows = report.data.holdout_rows;
const calStart = report.data.calibration_window_start_utc ?? report.data.calibration_region_start_utc;
const calEnd = report.data.calibration_window_end_exclusive_utc;
const calibrationRows =
  report.data.fold_rows?.calibration_rows_selected_window ??
  report.models.lightgbm.horizons["15"].calibration.calibration_rows;
if (!calStart || !calEnd || !calibrationRows) fail("Kalibrierfenster fehlt im Bericht");

const models = {};
for (const model of MODELS) {
  models[model] = {};
  for (const horizon of HORIZONS) {
    const entry = report.models?.[model]?.horizons?.[horizon];
    if (!entry) fail(`Eintrag fehlt: ${model}/${horizon}`);
    const label = `${model}/h${horizon}`;

    const manifestThresholds =
      manifest.models?.[model]?.horizons?.[horizon]?.thresholds;
    if (!manifestThresholds) fail(`Manifest-Schwellen fehlen: ${label}`);
    for (const point of POINTS) {
      checkClose(
        entry.thresholds?.[point],
        manifestThresholds[point],
        THRESHOLD_TOL,
        `${label} Schwelle ${point}`,
      );
    }

    const overall = entry.overall;
    if (overall.n !== holdoutRows) fail(`${label}: n ${overall.n} != ${holdoutRows}`);
    const reliability = entry.reliability;
    const bins = reliability.bins.filter((b) => b.count > 0).map((b) => ({
      bin: b.bin,
      lower: b.lower,
      upper: b.upper,
      count: b.count,
      meanPredicted: b.mean_predicted,
      observedRate: b.observed_rate,
      absGap: b.abs_gap,
    }));
    const weightedGap =
      bins.reduce((sum, b) => sum + (b.count / overall.n) * b.absGap, 0);
    checkClose(reliability.ece, weightedGap, RELIABILITY_TOL, `${label} ECE`);
    const maxGap = Math.max(...bins.map((b) => b.absGap));
    checkClose(reliability.max_abs_gap, maxGap, THRESHOLD_TOL, `${label} max. Abweichung`);
    const tailBins = bins.filter((b) => b.lower >= 0.3);
    const tailGap = tailBins.length > 0 ? Math.max(...tailBins.map((b) => b.absGap)) : null;
    if (tailGap === null) {
      if (entry.tail_gap !== null) fail(`${label}: Tail-Abweichung sollte null sein`);
    } else {
      checkClose(entry.tail_gap, tailGap, THRESHOLD_TOL, `${label} Tail-Abweichung`);
    }

    const calibration = entry.calibration;
    if (calibration.calibration_start_utc !== calStart) fail(`${label}: Kalibrierstart weicht ab`);
    if (calibration.calibration_end_exclusive_utc !== calEnd) fail(`${label}: Kalibrierende weicht ab`);
    if (calibration.calibration_rows !== calibrationRows) {
      fail(`${label}: Kalibrierzeilen weichen ab`);
    }

    const operatingPoints = {};
    for (const point of POINTS) {
      const op = entry.operating_points?.[point];
      if (!op) fail(`Betriebspunkt fehlt: ${label}/${point}`);
      checkClose(op.threshold, entry.thresholds[point], THRESHOLD_TOL, `${label}/${point} Schwelle`);
      operatingPoints[point] = {
        threshold: op.threshold,
        calibrationTss: op.calibration_tss,
        calibrationAlarmRate: op.calibration_alarm_rate,
        tss: op.overall.tss,
        hss: op.overall.hss,
        precision: op.overall.precision,
        recall: op.overall.recall,
        falseAlarmsPerDay: op.overall.false_alarms_per_day,
        alarmRate: op.overall.alarm_rate,
      };
    }
    checkClose(
      operatingPoints.tss_optimal.tss,
      overall.tss,
      THRESHOLD_TOL,
      `${label} TSS-optimal = Gesamt-TSS`,
    );

    models[model][horizon] = {
      thresholds: { ...entry.thresholds },
      calibrationPositiveRate: calibration.calibration_positive_rate,
      overall: pickOverall(overall),
      reliability: {
        n: reliability.n,
        ece: reliability.ece,
        maxAbsGap: reliability.max_abs_gap,
        tailGap: entry.tail_gap,
        bins,
      },
      operatingPoints,
    };
  }
}

for (const model of MODELS) {
  for (const horizon of HORIZONS) {
    const rows = models[model][horizon].overall.n;
    if (rows !== holdoutRows) fail(`${model}/h${horizon}: Zeilenzahl weicht ab`);
  }
}

const calibrationPositiveRates = new Set(
  MODELS.flatMap((m) => HORIZONS.map((h) => models[m][h].calibrationPositiveRate)),
);
if (calibrationPositiveRates.size > 3) fail("Unerwartete Kalibrier-Positivraten");

const output = {
  schema: "onset-holdout-v1",
  source:
    "Eingefrorene Phase-3-Holdout-Auswertung des Quellprojekts substorm-onset-forecast (data/reports/phase3/phase3_holdout.json)",
  evaluatedAt: report.generated_at_utc,
  holdout: {
    start: report.data.holdout_first_issue_utc,
    endExclusive:
      report.data.holdout_end_exclusive ?? report.data.final_holdout?.val_end_exclusive,
    lastIssue: report.data.holdout_last_issue_utc,
    rows: holdoutRows,
    onsets: report.data.primary_list.n_onsets_inside_holdout,
    labelSource: report.data.label_source?.title ?? "Newell & Gjerloev (2011)",
    labelSourceId: report.data.label_source?.id ?? "newell_gjerloev_2011",
    positiveRates: {
      "15": report.data.holdout_positive_rates.y_15,
      "30": report.data.holdout_positive_rates.y_30,
      "60": report.data.holdout_positive_rates.y_60,
    },
    oneTimeEvaluation: Boolean(report.evaluation.one_time_evaluation),
    evaluationCount: report.evaluation.evaluation_count,
    frozenBeforeHoldout: Boolean(report.evaluation.model_selection_frozen_before_holdout),
    noHoldoutTuning: Boolean(report.evaluation.no_holdout_tuning),
    noSecondEvaluation: Boolean(report.evaluation.no_second_evaluation),
  },
  calibration: {
    method: report.data.selected_calibration.method,
    windowDays: report.data.selected_calibration.window_days,
    start: calStart,
    endExclusive: calEnd,
    rows: calibrationRows,
    inheritedUnchanged:
      Boolean(report.data.selected_calibration.inherited_from_primary) &&
      MODELS.every((m) =>
        HORIZONS.every((h) => Boolean(report.models[m].horizons[h].calibration.inherited_from_primary)),
      ),
  },
  models,
};

const outPath = resolve(root, "public/data/onset-holdout.json");
writeFileSync(outPath, `${JSON.stringify(output, null, 2)}\n`);
console.log(
  `geschrieben: ${outPath} (${holdoutRows} Holdout-Zeilen, ${MODELS.length * HORIZONS.length} Modell-Horizont-Paare)`,
);
