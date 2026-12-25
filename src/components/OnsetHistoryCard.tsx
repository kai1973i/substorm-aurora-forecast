"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ONSET_MAX_DATA_AGE_MINUTES,
  buildSubstormOnsetStatus,
  loadOnsetModels,
  type OnsetLiveDataResult,
  type OnsetModelLoadState,
  type OnsetModelSet,
} from "@/lib/substorm-onset";
import {
  ONSET_HISTORY_HOURS,
  ONSET_HISTORY_STEP_MINUTES,
  buildOnsetHistory,
  type OnsetHistoryResult,
} from "@/lib/substorm-onset-history";
import OnsetHistoryChart from "@/components/OnsetHistoryChart";

function fmtUtc(ms: number): string {
  const d = new Date(ms);
  if (!Number.isFinite(d.getTime())) return "–";
  return (
    d.toLocaleString("de-DE", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    }) + " UTC"
  );
}

type HistoryViewState =
  | "loading"
  | "model_error"
  | "data_error"
  | "stale"
  | "computing"
  | "empty"
  | "error"
  | "ok";

/**
 * 24 h history tile for the frozen Phase-4 onset probabilities. Retrospectively scores the
 * same LightGBM/XGBoost boosters and causal feature pipeline for the last 24 h from the
 * current SWPC raw payload (15-minute grid). Missing windows stay gaps; stale raw data
 * (> 15 min) shows no chart, matching the current-probability tile.
 */
export default function OnsetHistoryCard({ live }: { live: OnsetLiveDataResult }) {
  const [models, setModels] = useState<OnsetModelSet | null>(null);
  const [modelState, setModelState] = useState<OnsetModelLoadState>("loading");
  const [attempt, setAttempt] = useState(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [history, setHistory] = useState<OnsetHistoryResult | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);

  // Re-evaluate the 15-minute data-age check while the page stays open.
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Share the cached model promise with OnsetCard; a failed load can be retried here too.
  useEffect(() => {
    let cancelled = false;
    setModelState("loading");
    const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
    const baseUrl = new URL(
      `${basePath}/models/substorm-onset/`,
      window.location.origin,
    ).href;
    loadOnsetModels(baseUrl).then(
      (loaded) => {
        if (cancelled) return;
        setModels(loaded);
        setModelState("ready");
      },
      () => {
        if (cancelled) return;
        setModels(null);
        setModelState("error");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const status = useMemo(
    () =>
      buildSubstormOnsetStatus({
        data: live.data,
        dataError: live.error,
        models,
        modelState,
        nowMs,
      }),
    [live, models, modelState, nowMs],
  );

  const data = live.data;
  useEffect(() => {
    setHistory(null);
    setHistoryError(null);
    if (!data || !models || modelState !== "ready") return;
    let cancelled = false;
    // Defer the scoring one tick so the rest of the page renders first.
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      try {
        const result = buildOnsetHistory({ data, models });
        if (!cancelled) setHistory(result);
      } catch (error) {
        if (!cancelled) {
          setHistoryError(
            error instanceof Error ? error.message : "Verlauf konnte nicht berechnet werden.",
          );
        }
      }
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [data, models, modelState]);

  let viewState: HistoryViewState;
  if (status.status === "loading") viewState = "loading";
  else if (status.status === "model_error") viewState = "model_error";
  else if (status.status === "data_error") viewState = "data_error";
  else if (status.status === "stale") viewState = "stale";
  else if (historyError) viewState = "error";
  else if (!history) viewState = "computing";
  else if (history.validPoints === 0) viewState = "empty";
  else viewState = "ok";

  const currentPointMissing =
    history !== null &&
    history.probabilities.lightgbm[15][history.times.length - 1] === null;

  return (
    <article
      className={`card onset-history-card onset-history-${viewState}`}
      data-onset-history-status={viewState}
      aria-label="Verlauf der Onset-Wahrscheinlichkeiten (24 h)"
    >
      <div className="onset-head">
        <div>
          <div className="card-label">Substurm · eigenes Modell</div>
          <h3>Onset-Wahrscheinlichkeiten · Verlauf 24 h</h3>
        </div>
        <span className="chip">
          {ONSET_HISTORY_HOURS} h · {ONSET_HISTORY_STEP_MINUTES}-Minuten-Raster
        </span>
      </div>

      <div className="onset-body">
        {viewState === "loading" ? (
          <p className="muted">Modell wird geladen …</p>
        ) : null}

        {viewState === "model_error" ? (
          <>
            <div className="onset-headline">{status.headline}</div>
            <p className="muted">{status.detail}</p>
            <button
              type="button"
              className="onset-retry"
              onClick={() => setAttempt((value) => value + 1)}
            >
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
              Bei einem Datenalter über {ONSET_MAX_DATA_AGE_MINUTES} Minuten zeigt auch die
              Verlaufskachel keine Historie; bitte die Daten aktualisieren.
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
            <div className="onset-headline">Keine Historie verfügbar</div>
            <p className="muted">
              In den letzten {ONSET_HISTORY_HOURS} Stunden liegen keine ausreichend vollständigen
              120-Minuten-Fenster vor. Benötigt werden je Ausgabezeit mindestens 50 % Rohabdeckung
              und mindestens 50 % gültige IMF- bzw. Plasma-Minuten.
            </p>
          </>
        ) : null}

        {viewState === "ok" && history ? (
          <>
            <OnsetHistoryChart history={history} />
            <p className="muted onset-history-meta">
              {history.validPoints.toLocaleString("de-DE")} von{" "}
              {history.totalPoints.toLocaleString("de-DE")} Rasterpunkten gültig
              {history.firstValidMs !== null
                ? ` · erster gültiger Punkt ${fmtUtc(history.firstValidMs)}`
                : ""}{" "}
              · Ausgabezeit {fmtUtc(history.issueMs)} · {history.stepMinutes}-Minuten-Raster
            </p>
            <p className="muted onset-history-note">
              Rückblickend mit denselben eingefrorenen Modellen und derselben Kalibrierung
              (LightGBM/XGBoost, 15/30/60 min) sowie denselben Mindestgrenzen (≥ 50 %
              Rohabdeckung, ≥ 50 % gültige IMF-/Plasma-Minuten, Randlücke ≤{" "}
              {ONSET_MAX_DATA_AGE_MINUTES} min) aus den aktuellen SWPC-Rohdaten berechnet. Keine
              archivierte Live-Historie und keine Interpolation über Lücken. SWPC liefert für die
              aktive Quelle etwa 24 h; die ersten Rasterpunkte des Fensters haben daher meist noch
              keine 120-Minuten-Vorgeschichte.
              {currentPointMissing
                ? " Der aktuelle Punkt ist wegen unvollständiger Eingaben nicht enthalten."
                : ""}
            </p>
          </>
        ) : null}
      </div>
    </article>
  );
}
