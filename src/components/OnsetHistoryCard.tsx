"use client";

import { useMemo, useState } from "react";
import MaterialIcon from "@/components/MaterialIcon";
import {
  ONSET_HORIZONS,
  type OnsetHorizon,
} from "@/lib/substorm-onset-features";
import {
  ONSET_MAX_DATA_AGE_MINUTES,
  ONSET_MODEL_LABELS,
  type OnsetLiveDataResult,
  type OnsetModelLoadState,
  type OnsetModelSet,
  type SubstormOnsetStatus,
} from "@/lib/substorm-onset";
import type {
  OnsetHistoryComputationState,
  OnsetHistoryResult,
} from "@/lib/substorm-onset-history";
import type { OnsetArchiveState } from "@/lib/substorm-onset-archive";
import {
  ONSET_ARCHIVE_WINDOWS,
  ONSET_HORIZON_COLORS,
  ONSET_RECONSTRUCTED_HOURS,
  chartViewFromArchive,
  chartViewFromHistory,
  dailyArchiveSummary,
  seriesHighlight,
  sourceSwitchCount,
  summarizeGaps,
  visibleModels,
  type OnsetArchiveDays,
  type OnsetChartView,
  type OnsetGapSummary,
  type OnsetModelMode,
  type OnsetReconstructedHours,
  type OnsetSeriesPointState,
} from "@/lib/substorm-onset-series";
import { buildOnsetMonitoring } from "@/lib/substorm-onset-monitoring";
import { onsetHoldoutBaseRates } from "@/lib/substorm-onset-holdout";
import type { OnsetVerification } from "@/lib/substorm-onset-verification";
import OnsetHistoryChart from "@/components/OnsetHistoryChart";
import OnsetMonitoringPanel from "@/components/OnsetMonitoringPanel";

type HistoryViewState =
  | "loading"
  | "model_error"
  | "data_error"
  | "stale"
  | "computing"
  | "empty"
  | "error"
  | "ok";

type SourceMode = "archive" | "reconstructed";

interface Props {
  live: OnsetLiveDataResult;
  status: SubstormOnsetStatus;
  models: OnsetModelSet | null;
  modelState: OnsetModelLoadState;
  reconstructed: OnsetHistoryResult | null;
  historyState: OnsetHistoryComputationState;
  historyError: string | null;
  archiveState: OnsetArchiveState;
  verification: OnsetVerification | null;
  verificationError: string | null;
  nowMs: number;
  onRetryModels: () => void;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function fmtPct(value: number | null, digits = 1): string {
  if (value === null || !Number.isFinite(value)) return "–";
  return `${(value * 100).toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })} %`;
}

function fmtUtc(ms: number, withYear = false): string {
  const d = new Date(ms);
  if (!Number.isFinite(d.getTime())) return "–";
  return (
    d.toLocaleString("de-DE", {
      ...(withYear ? { year: "2-digit" } : {}),
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    }) + " UTC"
  );
}

function shortGapLabel(state: OnsetSeriesPointState): string {
  if (state === "ok") return "gültig";
  if (state === "no_history") return "Lücke: Vorgeschichte fehlt";
  if (state === "incomplete") return "Lücke: Eingaben unvollständig";
  if (state === "tail_gap") return "Lücke: Randlücke";
  if (state === "stale") return "Lücke: Daten veraltet";
  if (state === "data_error") return "Lücke: keine Live-Daten";
  return "Lücke: Modellfehler";
}

function gapBreakdown(gaps: OnsetGapSummary): string {
  const parts: string[] = [];
  if (gaps.noHistory > 0) parts.push(`Vorgeschichte fehlt: ${gaps.noHistory}`);
  if (gaps.incomplete > 0) parts.push(`unvollständig: ${gaps.incomplete}`);
  if (gaps.tailGap > 0) parts.push(`Randlücke: ${gaps.tailGap}`);
  if (gaps.stale > 0) parts.push(`veraltet: ${gaps.stale}`);
  if (gaps.other > 0) parts.push(`andere: ${gaps.other}`);
  return parts.join(" · ");
}

function sourceLine(view: OnsetChartView): string {
  const segments = view.sourceSegments;
  if (segments.length === 0) return "Quelle: –";
  if (segments.length === 1) return `Quelle: ${segments[0].source}`;
  const switches = sourceSwitchCount(view.points);
  if (segments.length <= 2) {
    const parts = segments.map(
      (segment) => `${segment.source} ${fmtUtc(segment.fromMs)}–${fmtUtc(segment.toMs)}`,
    );
    return `Quellen: ${parts.join(" · ")} · ${switches} Wechsel`;
  }
  const unique = Array.from(new Set(segments.map((segment) => segment.source)));
  return `Quellen: ${unique.join(", ")} · ${switches} Wechsel`;
}

function VerificationStatusNote({ verification }: { verification: OnsetVerification | null }) {
  if (!verification) return null;
  const label =
    verification.status === "ok"
      ? "Kennzahlen verfügbar"
      : verification.status === "too_few_samples"
        ? "erste Stichproben, noch zu wenige"
        : verification.status === "no_omni_coverage"
          ? "wartet auf OMNI-Daten"
          : verification.status === "omni_unavailable"
            ? "OMNI-Abruf fehlgeschlagen"
            : "Archiv startet";
  return <span className="muted">({label})</span>;
}

export default function OnsetHistoryCard({
  live,
  status,
  models,
  modelState,
  reconstructed,
  historyState,
  historyError,
  archiveState,
  verification,
  verificationError,
  nowMs,
  onRetryModels,
}: Props) {
  const [sourceMode, setSourceMode] = useState<SourceMode>("archive");
  const [archiveDays, setArchiveDays] = useState<OnsetArchiveDays>(1);
  const [reconHours, setReconHours] = useState<OnsetReconstructedHours>(24);
  const [horizons, setHorizons] = useState<OnsetHorizon[]>([15, 30, 60]);
  const [modelMode, setModelMode] = useState<OnsetModelMode>("both");
  const [showThresholds, setShowThresholds] = useState(true);

  const archive = archiveState.archive;
  const archiveReady = useMemo(
    () =>
      Boolean(
        archive &&
          archive.records.some(
            (record) =>
              record.s === "ok" && record.p !== null && record.p.some((v) => v !== null),
          ),
      ),
    [archive],
  );
  const effectiveSource: SourceMode = archiveReady ? sourceMode : "reconstructed";
  const endMs = Math.floor(nowMs / 60_000) * 60_000;
  const archiveView = useMemo(
    () =>
      archive && archiveReady
        ? chartViewFromArchive(archive, { days: archiveDays, endMs })
        : null,
    [archive, archiveReady, archiveDays, endMs],
  );
  const reconView = useMemo(
    () =>
      reconstructed
        ? chartViewFromHistory(reconstructed, {
            hours: reconHours,
            source: live.data?.source ?? null,
          })
        : null,
    [reconstructed, reconHours, live.data?.source],
  );
  const activeView = effectiveSource === "archive" ? archiveView : reconView;

  const baseRates = useMemo(() => onsetHoldoutBaseRates(), []);
  const thresholds = useMemo(() => {
    if (!models) return null;
    const out = {} as Record<OnsetHorizon, number>;
    for (const horizon of ONSET_HORIZONS) {
      const lgb =
        models.manifest.models.lightgbm.horizons[String(horizon)].thresholds
          .alarm_budget_5pct;
      const xgb =
        models.manifest.models.xgboost.horizons[String(horizon)].thresholds
          .alarm_budget_5pct;
      out[horizon] =
        typeof lgb === "number" && typeof xgb === "number"
          ? Math.min(lgb, xgb)
          : Number.NaN;
    }
    return out;
  }, [models]);

  const observedOnsetsMs = useMemo(
    () =>
      verification
        ? verification.observedOnsets
            .map((iso) => Date.parse(iso))
            .filter((t) => Number.isFinite(t))
        : [],
    [verification],
  );

  const monitoring = useMemo(
    () =>
      buildOnsetMonitoring({
        archive: archiveState.archive,
        archiveError: archiveState.error,
        archiveUnavailable: archiveState.unavailable,
        reconstructed,
        status,
        models,
        verification,
        nowMs,
      }),
    [
      archiveState.archive,
      archiveState.error,
      archiveState.unavailable,
      reconstructed,
      status,
      models,
      verification,
      nowMs,
    ],
  );

  let viewState: HistoryViewState;
  if (modelState === "loading") viewState = "loading";
  else if (modelState === "error" || !models) viewState = "model_error";
  else if (effectiveSource === "archive" && archiveView) {
    viewState = archiveView.validPoints > 0 ? "ok" : "empty";
  } else if (status.status === "data_error") viewState = "data_error";
  else if (status.status === "stale") viewState = "stale";
  else if (historyState === "error") viewState = "error";
  else if (historyState !== "ok" || !reconView) viewState = "computing";
  else if (reconView.validPoints === 0) viewState = "empty";
  else viewState = "ok";

  const highlight =
    activeView !== null ? seriesHighlight(activeView, horizons, modelMode) : null;
  const gaps = activeView !== null ? summarizeGaps(activeView.points) : null;
  const activeHorizons = ONSET_HORIZONS.filter((h) => horizons.includes(h));
  const visibleModelList = visibleModels(modelMode);
  const onsetsInViewCount =
    activeView !== null
      ? observedOnsetsMs.filter(
          (t) => t >= activeView.fromMs && t <= activeView.toMs,
        ).length
      : 0;

  const periodLabel =
    effectiveSource === "archive"
      ? archiveDays === 1
        ? "24 h"
        : `${archiveDays} Tage`
      : `${reconHours} h`;
  const chipLabel =
    effectiveSource === "archive"
      ? `${periodLabel} · Archiv`
      : `${periodLabel} · Rückblick`;

  const toggleHorizon = (horizon: OnsetHorizon) => {
    setHorizons((previous) => {
      const next = new Set(previous);
      if (next.has(horizon)) {
        if (next.size === 1) return previous;
        next.delete(horizon);
      } else {
        next.add(horizon);
      }
      return ONSET_HORIZONS.filter((h) => next.has(h));
    });
  };

  let archiveFallbackNote: string | null = null;
  if (sourceMode === "archive" && !archiveReady) {
    if (archiveState.loading) {
      archiveFallbackNote =
        "Archiv wird geladen … Angezeigt wird die rückblickende Berechnung.";
    } else if (archiveState.unavailable) {
      archiveFallbackNote =
        "Archiv startet mit dem ersten Workflow-Lauf. Angezeigt wird die rückblickende Berechnung.";
    } else if (archiveState.error) {
      archiveFallbackNote = `${archiveState.error} Angezeigt wird die rückblickende Berechnung.`;
    } else if (archive && archive.records.length > 0) {
      archiveFallbackNote =
        "Im Archiv liegen noch keine gültigen Ausgaben vor. Angezeigt wird die rückblickende Berechnung.";
    } else if (archive) {
      archiveFallbackNote =
        "Das Archiv ist noch leer. Angezeigt wird die rückblickende Berechnung.";
    }
  }

  const lastPoint =
    activeView && activeView.points.length > 0
      ? activeView.points[activeView.points.length - 1]
      : null;
  const lastArchiveAgeMinutes =
    lastPoint && activeView?.mode === "archive"
      ? Math.max(0, Math.round((nowMs - lastPoint.t) / 60_000))
      : null;

  const showPointTable =
    activeView !== null && (activeView.mode === "reconstructed" || archiveDays === 1);
  const tableSeries =
    activeView !== null
      ? activeHorizons.flatMap((horizon) =>
          visibleModelList.map((model) => ({ model, horizon })),
        )
      : [];
  const dailyRows =
    activeView && activeView.mode === "archive" && archiveDays > 1
      ? dailyArchiveSummary(activeView, horizons, modelMode)
      : [];

  return (
    <article
      className={`card onset-history-card onset-history-${viewState} onset-history-source-${effectiveSource}`}
      data-onset-history-status={viewState}
      data-onset-history-source={effectiveSource}
      data-onset-history-valid={activeView?.validPoints ?? 0}
      data-onset-history-total={activeView?.totalPoints ?? 0}
      aria-label={`Verlauf der Onset-Wahrscheinlichkeiten (${chipLabel})`}
    >
      <div className="onset-head">
        <div>
          <div className="card-label">Substurm · Verlauf</div>
          <h3>Onset-Wahrscheinlichkeiten · Verlauf</h3>
        </div>
        <span className="chip">{chipLabel}</span>
      </div>

      <div className="onset-body">
        {viewState !== "loading" && viewState !== "model_error" ? (
          <div className="onset-controls">
            <div className="onset-control-row">
              <div className="segmented" role="group" aria-label="Datenquelle">
                <button
                  type="button"
                  className="seg-btn"
                  aria-pressed={effectiveSource === "archive"}
                  disabled={!archiveReady}
                  title={
                    archiveReady
                      ? "Archivierte, tatsächlich ausgegebene Prognosen"
                      : "Archiv noch nicht verfügbar"
                  }
                  onClick={() => setSourceMode("archive")}
                >
                  Archiv
                </button>
                <button
                  type="button"
                  className="seg-btn"
                  aria-pressed={effectiveSource === "reconstructed"}
                  onClick={() => setSourceMode("reconstructed")}
                >
                  Rückblick
                </button>
              </div>
              <div className="segmented" role="group" aria-label="Zeitraum">
                {effectiveSource === "archive"
                  ? ONSET_ARCHIVE_WINDOWS.map((days) => (
                      <button
                        key={days}
                        type="button"
                        className="seg-btn"
                        aria-pressed={archiveDays === days}
                        onClick={() => setArchiveDays(days)}
                      >
                        {days === 1 ? "24 h" : `${days} Tage`}
                      </button>
                    ))
                  : ONSET_RECONSTRUCTED_HOURS.map((hours) => (
                      <button
                        key={hours}
                        type="button"
                        className="seg-btn"
                        aria-pressed={reconHours === hours}
                        onClick={() => setReconHours(hours)}
                      >
                        {hours} h
                      </button>
                    ))}
              </div>
            </div>
            <div className="onset-control-row">
              <div className="segmented" role="group" aria-label="Horizonte">
                {ONSET_HORIZONS.map((horizon) => (
                  <button
                    key={horizon}
                    type="button"
                    className="seg-btn horizon-toggle"
                    aria-pressed={horizons.includes(horizon)}
                    onClick={() => toggleHorizon(horizon)}
                  >
                    <span
                      className="horizon-dot"
                      style={{ background: ONSET_HORIZON_COLORS[horizon] }}
                    />
                    {horizon} min
                  </button>
                ))}
              </div>
              <div className="segmented" role="group" aria-label="Modelle">
                <button
                  type="button"
                  className="seg-btn"
                  aria-pressed={modelMode === "both"}
                  onClick={() => setModelMode("both")}
                >
                  Beide
                </button>
                <button
                  type="button"
                  className="seg-btn"
                  aria-pressed={modelMode === "lightgbm"}
                  onClick={() => setModelMode("lightgbm")}
                >
                  LightGBM
                </button>
                <button
                  type="button"
                  className="seg-btn"
                  aria-pressed={modelMode === "xgboost"}
                  onClick={() => setModelMode("xgboost")}
                >
                  XGBoost
                </button>
              </div>
              <button
                type="button"
                className={`seg-btn threshold-toggle ${showThresholds ? "threshold-on" : ""}`}
                aria-pressed={showThresholds}
                onClick={() => setShowThresholds((value) => !value)}
              >
                Schwellen
              </button>
            </div>
          </div>
        ) : null}

        {archiveFallbackNote && viewState !== "loading" && viewState !== "model_error" ? (
          <p className="muted onset-archive-note" data-onset-archive-note>
            {archiveFallbackNote}
          </p>
        ) : null}

        {viewState === "loading" ? <p className="muted">Modell wird geladen …</p> : null}

        {viewState === "model_error" ? (
          <>
            <div className="onset-headline">{status.headline}</div>
            <p className="muted">{status.detail}</p>
            <button
              type="button"
              className="btn-with-icon onset-retry"
              onClick={onRetryModels}
            >
              <MaterialIcon name="refresh" />
              Modell erneut laden
            </button>
          </>
        ) : null}

        {viewState === "data_error" ? (
          <>
            <div className="onset-headline">{status.headline}</div>
            <p className="muted">{status.detail}</p>
          </>
        ) : null}

        {viewState === "stale" ? (
          <>
            <div className="onset-headline">{status.headline}</div>
            <p className="muted">{status.detail}</p>
            {status.dataAgeMinutes !== null ? (
              <div className="chips onset-chips">
                <span className="chip warn">
                  Datenalter {status.dataAgeMinutes} min · Grenze {ONSET_MAX_DATA_AGE_MINUTES} min
                </span>
              </div>
            ) : null}
            <p className="muted onset-note">
              Bei einem Datenalter über {ONSET_MAX_DATA_AGE_MINUTES} Minuten zeigt der Rückblick
              keine Historie. Archivierte Ausgaben bleiben unter „Archiv“ verfügbar, sobald
              vorhanden.
            </p>
          </>
        ) : null}

        {viewState === "computing" ? <p className="muted">Verlauf wird berechnet …</p> : null}

        {viewState === "error" ? (
          <>
            <div className="onset-headline">Keine Aussage – Verlauf nicht berechenbar</div>
            <p className="muted">{historyError}</p>
          </>
        ) : null}

        {viewState === "empty" ? (
          <>
            <div className="onset-headline">
              {effectiveSource === "archive"
                ? "Keine gültigen archivierten Ausgaben im Zeitraum"
                : "Keine Historie verfügbar"}
            </div>
            {effectiveSource === "archive" ? (
              <p className="muted">
                Im gewählten Zeitraum ({periodLabel}) hat der Workflow keine gültige Ausgabe
                gespeichert. Wechsle zu 7 oder 30 Tagen oder zeige den rückblickenden Verlauf.
              </p>
            ) : (
              <p className="muted">
                In den letzten {reconHours} Stunden liegen keine ausreichend vollständigen
                120-Minuten-Fenster vor. Benötigt werden je Ausgabezeit mindestens 50 %
                Rohabdeckung und mindestens 50 % gültige IMF- bzw. Plasma-Minuten.
              </p>
            )}
          </>
        ) : null}

        {viewState === "ok" && activeView ? (
          <>
            {effectiveSource === "archive" && status.status !== "ok" ? (
              <div className="alert warn onset-history-alert" data-onset-history-current-warning>
                Aktuell: {status.headline}. Der Verlauf zeigt weiter die gespeicherten
                archivierten Ausgaben.
              </div>
            ) : null}

            <OnsetHistoryChart
              view={activeView}
              horizons={horizons}
              modelMode={modelMode}
              showThresholds={showThresholds}
              thresholds={thresholds}
              baseRates={baseRates}
              observedOnsetsMs={observedOnsetsMs}
            />

            {highlight?.max ? (
              <div className="onset-history-highlight" data-onset-history-highlight>
                Höchster Wert im Zeitraum:{" "}
                <strong>{fmtPct(highlight.max.value)}</strong> · {highlight.max.horizon} min ·{" "}
                {fmtUtc(highlight.max.t)} <span className="muted">({ONSET_MODEL_LABELS[highlight.max.model]})</span>
              </div>
            ) : null}

            <p className="muted onset-history-meta">
              {activeView.validPoints} von {activeView.totalPoints}{" "}
              {activeView.mode === "archive"
                ? archiveDays === 1
                  ? "archivierten Ausgaben der letzten 24 h"
                  : `archivierten Ausgaben der letzten ${archiveDays} Tage`
                : "Rasterpunkten"}{" "}
              gültig
              {gaps && gaps.total > 0
                ? ` · Lücken: ${gaps.total}${gapBreakdown(gaps) ? ` (${gapBreakdown(gaps)})` : ""}`
                : ""}
              {onsetsInViewCount > 0 ? ` · AL-Onsets im Zeitraum: ${onsetsInViewCount}` : ""}
            </p>
            <p className="muted onset-history-meta">
              {sourceLine(activeView)} ·{" "}
              {activeView.mode === "archive"
                ? `letzte Ausgabe: ${lastPoint ? fmtUtc(lastPoint.t) : "–"}${
                    lastArchiveAgeMinutes !== null
                      ? ` (${lastArchiveAgeMinutes <= 0 ? "gerade eben" : `vor ${lastArchiveAgeMinutes} min`})`
                      : ""
                  }`
                : `Ausgabezeit: ${fmtUtc(activeView.toMs)}`}{" "}
              ·{" "}
              {activeView.mode === "archive"
                ? "ca. 15-Minuten-Takt (GitHub-Workflow)"
                : `${activeView.stepMinutes}-Minuten-Raster`}
              {effectiveSource === "archive" &&
              lastArchiveAgeMinutes !== null &&
              lastArchiveAgeMinutes > 30 ? (
                <span className="chip warn onset-history-age-chip">
                  letzte Ausgabe {lastArchiveAgeMinutes} min alt
                </span>
              ) : null}
            </p>
            <p className="muted onset-history-baserate">
              Basisrate (Kalibrierfenster 2025-11–2026-10):{" "}
              {activeHorizons
                .map((horizon) => `${horizon} min ${fmtPct(baseRates[horizon])}`)
                .join(" · ")}{" "}
              · Schwellen: 5-%-Alarmbudget, vorläufig.
            </p>
            <p className="muted onset-history-note">
              {activeView.mode === "archive"
                ? "Archiv: tatsächlich ausgegebene Prognosen im ca. 15-Minuten-Takt; Lücken bleiben Lücken, keine Interpolation. Fehlende Workflow-Läufe erscheinen als Bruch."
                : `Rückblick: mit den eingefrorenen Modellen aus den aktuellen SWPC-Rohdaten neu berechnet; Lücken bleiben Lücken, keine Interpolation. SWPC liefert etwa 24 h – am Anfang fehlt meist die 120-Minuten-Vorgeschichte.`}
            </p>

            <details className="onset-details onset-history-details">
              <summary>
                Werte als Tabelle
                <MaterialIcon name="expand_more" className="disclosure-icon" />
              </summary>
              {showPointTable ? (
                <div className="table-scroll onset-values-wrap">
                  <table
                    className="onset-values-table"
                    aria-label="Verlaufswerte je Zeitpunkt"
                  >
                    <thead>
                      <tr>
                        <th scope="col">Zeit (UTC)</th>
                        <th scope="col">Status</th>
                        {tableSeries.map(({ model, horizon }) => (
                          <th scope="col" className="num" key={`${model}-${horizon}`}>
                            {ONSET_MODEL_LABELS[model]} {horizon} min
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {activeView.points.map((point, index) => (
                        <tr key={`${point.t}-${index}`}>
                          <td>{fmtUtc(point.t)}</td>
                          <td>{shortGapLabel(point.state)}</td>
                          {tableSeries.map(({ model, horizon }) => (
                            <td className="num" key={`${model}-${horizon}`}>
                              {point.probabilities[model][horizon] !== null
                                ? fmtPct(point.probabilities[model][horizon] as number)
                                : "–"}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="table-scroll onset-values-wrap">
                  <table
                    className="onset-values-table"
                    aria-label="Tagesübersicht der archivierten Ausgaben"
                  >
                    <thead>
                      <tr>
                        <th scope="col">Datum (UTC)</th>
                        <th scope="col" className="num">
                          Ausgaben
                        </th>
                        <th scope="col" className="num">
                          gültig
                        </th>
                        <th scope="col" className="num">
                          Lücken
                        </th>
                        <th scope="col">Maximum</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dailyRows.map((row) => (
                        <tr key={row.dateKey}>
                          <td>{row.label}</td>
                          <td className="num">{row.records}</td>
                          <td className="num">{row.valid}</td>
                          <td className="num">{row.gaps}</td>
                          <td>
                            {row.max
                              ? `${fmtPct(row.max.value)} (${row.max.horizon} min, ${fmtUtc(row.max.t)})`
                              : "–"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {tableSeries.length === 0 || activeView.points.length === 0 ? (
                <p className="muted">Keine Werte für die gewählten Filter.</p>
              ) : null}
            </details>

            <details className="onset-details onset-history-details">
              <summary>
                Verlässlichkeit, Drift und AL-Prüfung{" "}
                <VerificationStatusNote verification={verification} />
                <MaterialIcon name="expand_more" className="disclosure-icon" />
              </summary>
              <OnsetMonitoringPanel
                monitoring={monitoring}
                verification={verification}
                verificationError={verificationError}
              />
            </details>
          </>
        ) : null}
      </div>
    </article>
  );
}
