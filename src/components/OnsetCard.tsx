"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ONSET_HORIZONS,
  ONSET_MAX_DATA_AGE_MINUTES,
  ONSET_MODEL_LABELS,
  ONSET_MODEL_NAMES,
  buildSubstormOnsetStatus,
  loadOnsetModels,
  type OnsetLiveDataResult,
  type OnsetModelLoadState,
  type OnsetModelSet,
  type SubstormOnsetStatus,
} from "@/lib/substorm-onset";
import {
  ONSET_HOLDOUT,
  ONSET_HOLDOUT_MODEL_LABELS,
  onsetHoldoutEntries,
  onsetHoldoutSummary,
} from "@/lib/substorm-onset-holdout";

function pct(value: number, digits = 1): string {
  if (!Number.isFinite(value)) return "–";
  return `${(value * 100).toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })} %`;
}

function pctRange(min: number, max: number, digits = 1): string {
  return `${pct(min, digits)}–${pct(max, digits)}`;
}

function numRange(min: number, max: number, digits: number): string {
  return `${fmtNum(min, digits)}–${fmtNum(max, digits)}`;
}

function fmtNum(value: number, digits: number): string {
  return value.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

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

function qualityChips(status: SubstormOnsetStatus) {
  const q = status.quality;
  if (!q) return null;
  const covOk = Number.isFinite(q.rawCoverage120) && q.rawCoverage120 >= 0.5;
  const imfOk = Number.isFinite(q.imfValidFrac120) && q.imfValidFrac120 >= 0.5;
  const plasmaOk = Number.isFinite(q.plasmaValidFrac120) && q.plasmaValidFrac120 >= 0.5;
  return (
    <div className="chips onset-chips">
      <span className={`chip ${covOk ? "ok" : "warn"}`}>
        Fenster {q.rawRowsIn120minWindow}/120 min
      </span>
      <span className={`chip ${imfOk ? "ok" : "warn"}`}>IMF gültig {pct(q.imfValidFrac120)}</span>
      <span className={`chip ${plasmaOk ? "ok" : "warn"}`}>
        Plasma gültig {pct(q.plasmaValidFrac120)}
      </span>
      <span className="chip">
        gefüllt IMF {pct(q.imfFilledFrac120)} / Plasma {pct(q.plasmaFilledFrac120)}
      </span>
    </div>
  );
}

/**
 * Frozen Phase-4 substorm-onset tile (LightGBM + XGBoost, 64 features, 15/30/60 min).
 * The six boosters and the manifest are fetched once from `public/models/substorm-onset/`
 * (relative to the Next.js basePath); the live inputs come from the shared SWPC fetch.
 */
export default function OnsetCard({ live }: { live: OnsetLiveDataResult }) {
  const [models, setModels] = useState<OnsetModelSet | null>(null);
  const [modelState, setModelState] = useState<OnsetModelLoadState>("loading");
  const [attempt, setAttempt] = useState(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Re-evaluate the 15-minute data-age check while the page stays open (no refetch needed).
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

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

  const ok = status.status === "ok" && status.probabilities !== null;
  const probabilities = status.probabilities;
  const q = status.quality;
  const holdoutSummary = onsetHoldoutSummary();
  const holdoutDateRange = `${ONSET_HOLDOUT.holdout.start.slice(0, 10)} bis ${ONSET_HOLDOUT.holdout.lastIssue.slice(0, 10)}`;

  const thresholdLine = ok
    ? ONSET_MODEL_NAMES.map((model) => {
        const parts = ONSET_HORIZONS.map((horizon) => {
          const threshold = probabilities![model][horizon].thresholds.alarm_budget_5pct;
          return `${horizon} min ${typeof threshold === "number" ? pct(threshold) : "–"}`;
        });
        return `${ONSET_MODEL_LABELS[model]}: ${parts.join(" · ")}`;
      }).join("; ")
    : null;
  const rawLine = ok
    ? ONSET_HORIZONS.map(
        (horizon) =>
          `${horizon} min ${fmtNum(probabilities!.lightgbm[horizon].raw, 3)} / ${fmtNum(
            probabilities!.xgboost[horizon].raw,
            3,
          )}`,
      ).join(" · ")
    : null;
  const issueLine =
    ok && status.issueMs !== null && q?.lastEarthMinuteMs != null
      ? `Ausgabezeit ${fmtUtc(status.issueMs)} (Erdzeit) · jüngste Erdzeit-Minute ${fmtUtc(
          q.lastEarthMinuteMs,
        )} · Randlücke ${q.tailGapMinutes ?? 0} min · Quelle ${status.source}${
          status.fallbackUsed ? " (Backup)" : ""
        }`
      : null;

  return (
    <article
      className={`card onset-card onset-status-${status.status}`}
      aria-label={`Substurm-Onset-Prognose (LightGBM/XGBoost): ${status.headline}`}
      data-substorm-onset-status={status.status}
    >
      <div className="onset-head">
        <div>
          <div className="card-label">Substurm · eigenes Modell</div>
          <h3>Substurm-Onset-Prognose</h3>
        </div>
        <span className="chip">LightGBM + XGBoost · 64 Features</span>
      </div>

      {ok && probabilities ? (
        <div className="onset-body">
          <div className="table-scroll onset-table-wrap">
            <table
              className="onset-table"
              aria-label="Kalibrierte Onset-Wahrscheinlichkeiten je Modell und Horizont"
            >
              <thead>
                <tr>
                  <th scope="col">Modell</th>
                  {ONSET_HORIZONS.map((horizon) => (
                    <th scope="col" className="num" key={horizon}>
                      {horizon} min
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ONSET_MODEL_NAMES.map((model) => (
                  <tr key={model}>
                    <th scope="row">{ONSET_MODEL_LABELS[model]}</th>
                    {ONSET_HORIZONS.map((horizon) => {
                      const cell = probabilities[model][horizon];
                      return (
                        <td
                          key={horizon}
                          className="num"
                          data-onset-prob={`${model}-${horizon}`}
                          title={`Roher Margin ${fmtNum(cell.raw, 4)} · kalibrierte Wahrscheinlichkeit ${pct(
                            cell.probability,
                          )}`}
                        >
                          {pct(cell.probability)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {issueLine ? <p className="muted onset-issue">{issueLine}</p> : null}
          {qualityChips(status)}
          <p className="muted onset-holdout-line">
            Holdout {holdoutDateRange} (einmalig, {holdoutSummary.rows.toLocaleString("de-DE")}{" "}
            Ausgabeminuten): TSS {numRange(holdoutSummary.tssMin, holdoutSummary.tssMax, 3)} · Brier{" "}
            {numRange(holdoutSummary.brierMin, holdoutSummary.brierMax, 3)} · Kalibrierfehler ECE{" "}
            {pctRange(holdoutSummary.eceMin, holdoutSummary.eceMax, 2)} · eingefroren, nicht neu
            berechnet · Details unten und im Tab „Prüfung“.
          </p>
          <details className="onset-details">
            <summary>Schwellen (5-%-Alarmbudget), Rohwerte und Holdout-Kennzahlen</summary>
            <p className="muted">
              Schwellen für p ≥ Schwelle im Kalibrierfenster: {thresholdLine}. Es ist kein
              operativer Betriebspunkt festgelegt; die Kachel vergleicht nicht automatisch mit
              einer Alarmgrenze. Rohe Margins (LightGBM / XGBoost): {rawLine}.
            </p>
            <div className="table-scroll onset-holdout-table-wrap">
              <table
                className="onset-holdout-table"
                aria-label="Holdout- und Kalibrierkennzahlen der Onset-Modelle"
              >
                <thead>
                  <tr>
                    <th scope="col">Modell</th>
                    <th scope="col">H</th>
                    <th scope="col" className="num">
                      TSS
                    </th>
                    <th scope="col" className="num">
                      Brier
                    </th>
                    <th scope="col" className="num">
                      ECE
                    </th>
                    <th scope="col" className="num">
                      max. Abw.
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {onsetHoldoutEntries().map(({ model, horizon, entry }) => (
                    <tr key={`${model}-${horizon}`} data-onset-holdout={`${model}-${horizon}`}>
                      <th scope="row">{ONSET_HOLDOUT_MODEL_LABELS[model]}</th>
                      <td>{horizon} min</td>
                      <td className="num">{fmtNum(entry.overall.tss, 3)}</td>
                      <td className="num">{fmtNum(entry.overall.brier, 3)}</td>
                      <td className="num">{pct(entry.reliability.ece, 2)}</td>
                      <td className="num">{pct(entry.reliability.maxAbsGap, 2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted onset-holdout-note">
              Holdout {holdoutDateRange} (UTC), einmalige Auswertung im Quellprojekt mit
              eingefrorenem Modell, Kalibrierung und Schwellen; für diese App nicht neu ausgewertet.
              TSS bei TSS-optimaler Schwelle (sehr niedrig, daher viele Fehlalarme); Brier ist
              schwellenunabhängig. ECE = mittlerer Kalibrierfehler über 10 Wahrscheinlichkeits-Bins,
              max. Abw. = größter Bin-Abstand. PR-AUC, HSS, Betriebspunkte (1 %/5 % Alarmbudget) und
              Fehlalarme pro Tag stehen im Tab „Prüfung“.
            </p>
          </details>
          <p className="muted onset-note">{status.modelNote}</p>
        </div>
      ) : (
        <div className="onset-body">
          <div className="onset-headline">{status.headline}</div>
          <p className="muted">{status.detail}</p>
          {status.status === "stale" && status.dataAgeMinutes !== null ? (
            <div className="chips onset-chips">
              <span className="chip warn">
                Datenalter {status.dataAgeMinutes} min · Grenze {ONSET_MAX_DATA_AGE_MINUTES} min
              </span>
            </div>
          ) : null}
          {qualityChips(status)}
          {status.status === "model_error" ? (
            <button
              type="button"
              className="onset-retry"
              onClick={() => setAttempt((value) => value + 1)}
            >
              Modell erneut laden
            </button>
          ) : null}
          <p className="muted onset-note">{status.inputsText}</p>
          <p className="muted onset-note">{status.modelNote}</p>
        </div>
      )}

      <p className="muted onset-method">{status.methodNote}</p>
    </article>
  );
}
