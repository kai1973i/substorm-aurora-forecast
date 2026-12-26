"use client";

import MaterialIcon from "@/components/MaterialIcon";
import {
  ONSET_HORIZONS,
  ONSET_MAX_DATA_AGE_MINUTES,
  ONSET_MODEL_LABELS,
  ONSET_MODEL_NAMES,
  type OnsetModelLoadState,
  type SubstormOnsetStatus,
} from "@/lib/substorm-onset";
import {
  ONSET_TREND_STEADY_PP,
  type OnsetHorizonSummary,
  type OnsetHorizonVerdict,
  type OnsetSummary,
} from "@/lib/substorm-onset-summary";
import { ONSET_HORIZON_COLORS } from "@/lib/substorm-onset-series";
import {
  ONSET_HOLDOUT,
  ONSET_HOLDOUT_MODEL_LABELS,
  onsetHoldoutBaseRates,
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

function wholePct(value: number): string {
  if (!Number.isFinite(value)) return "–";
  return `${(value * 100).toLocaleString("de-DE", {
    maximumFractionDigits: 0,
  })} %`;
}

function rangePct(min: number, max: number, digits = 1): string {
  if (Math.abs(max - min) < 0.0005) return pct(min, digits);
  return `${pct(min, digits)}–${pct(max, digits)}`;
}

function fmtNum(value: number, digits: number): string {
  return value.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtSignedPp(value: number): string {
  const digits = 1;
  const text = value.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return value > 0 ? `+${text}` : text;
}

function fmtUtc(ms: number, withDate = true): string {
  const d = new Date(ms);
  if (!Number.isFinite(d.getTime())) return "–";
  return (
    d.toLocaleString("de-DE", {
      ...(withDate ? { day: "2-digit", month: "2-digit" } : {}),
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    }) + " UTC"
  );
}

const VERDICT_CHIP: Record<OnsetHorizonVerdict, { label: string; cls: string }> = {
  under: { label: "unter Schwelle", cls: "ok" },
  mixed: { label: "grenzwertig", cls: "warn" },
  over: { label: "über Schwelle", cls: "bad" },
};

const OVERALL_TITLE: Record<OnsetHorizonVerdict, string> = {
  under: "Ruhig",
  mixed: "Beobachten",
  over: "Erhöht",
};

function overallSentence(summary: OnsetSummary): string {
  if (summary.overall === "under") {
    return "Alle Horizonte liegen unter der vorläufigen 5-%-Alarmgrenze. Für die nächsten 15 bis 60 Minuten zeigt das Modell keinen erhöhten Substurm-Hinweis.";
  }
  if (summary.overall === "mixed") {
    const mixed = ONSET_HORIZONS.filter((h) => summary.horizons[h].verdict === "mixed");
    return `Für ${mixed.join(" und ")} min liegen die beiden Modelle an der vorläufigen Schwelle auseinander. Aufmerksam beobachten, aber kein klarer Alarm.`;
  }
  const over = ONSET_HORIZONS.filter((h) => summary.horizons[h].verdict === "over");
  return `Für ${over.join(" und ")} min liegt die Wahrscheinlichkeit über der vorläufigen 5-%-Alarmgrenze. Ein Substurm ist möglich; Bedingungen weiter beobachten.`;
}

function trendLine(horizonSummary: OnsetHorizonSummary, historyReady: boolean): string {
  if (!historyReady) return "wird berechnet …";
  if (horizonSummary.trendMeanPp === null || horizonSummary.trendDirection === null) {
    return "kein Vergleichswert";
  }
  if (horizonSummary.trendDirection === "steady") {
    return `stabil (${fmtSignedPp(horizonSummary.trendMeanPp)} %-Punkte, unter ${ONSET_TREND_STEADY_PP})`;
  }
  return `${horizonSummary.trendDirection === "rising" ? "steigend" : "fallend"} (${fmtSignedPp(
    horizonSummary.trendMeanPp,
  )} %-Punkte)`;
}

function agreementText(summary: OnsetSummary): string {
  if (summary.agreement === null || summary.spreadPpMax === null) return "–";
  const label =
    summary.agreement === "einig"
      ? "Modelle einig"
      : summary.agreement === "leicht"
        ? "Modelle leicht unterschiedlich"
        : "Modelle uneinig";
  return `${label} (Abstand bis ${fmtNum(summary.spreadPpMax, 1)} %-Punkte)`;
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

export interface OnsetCardProps {
  status: SubstormOnsetStatus;
  modelState: OnsetModelLoadState;
  summary: OnsetSummary | null;
  historyReady: boolean;
  onRetryModels: () => void;
}

/**
 * Outdoor-first Onset tile: three large horizon cards with the LightGBM/XGBoost range,
 * plain verdict against the provisional 5%-alarm-budget threshold, base rate, 60-minute
 * trend, 24-hour maximum and model agreement. Detailed tables and holdout metrics stay
 * available in a collapsed technical section.
 */
export default function OnsetCard({
  status,
  modelState,
  summary,
  historyReady,
  onRetryModels,
}: OnsetCardProps) {
  const ok =
    status.status === "ok" &&
    status.probabilities !== null &&
    summary !== null;
  const probabilities = status.probabilities;
  const q = status.quality;
  const baseRates = onsetHoldoutBaseRates();
  const holdoutSummary = onsetHoldoutSummary();
  const calibrationDateRange = `${ONSET_HOLDOUT.evaluation.start.slice(0, 10)} bis ${ONSET_HOLDOUT.evaluation.lastIssue.slice(0, 10)}`;
  const chip = VERDICT_CHIP[summary?.overall ?? "under"];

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
  const holdout60 = summary?.horizons[60] ?? null;

  return (
    <article
      className={`card onset-card onset-status-${status.status}`}
      aria-label={`Substurm-Onset-Prognose (LightGBM/XGBoost): ${status.headline}`}
      data-substorm-onset-status={status.status}
      data-onset-overall={ok ? summary?.overall : undefined}
    >
      <div className="onset-head">
        <div>
          <div className="card-label">Substurm · eigenes Modell</div>
          <h3>Substurm-Onset-Prognose</h3>
        </div>
        <span className="chip">15 / 30 / 60 min · 2 Modelle</span>
      </div>

      {ok && probabilities && summary ? (
        <div className="onset-body">
          <div className={`onset-lage onset-lage-${summary.overall}`} data-onset-lage>
            <div className="onset-lage-head">
              <div>
                <div className="onset-lage-kicker">Substurm-Onset-Risiko · nächste 15–60 min</div>
                <div className="onset-lage-title-row">
                  <span className="onset-lage-title">{OVERALL_TITLE[summary.overall]}</span>
                  <span className={`chip ${chip.cls}`}>{chip.label}</span>
                </div>
              </div>
            </div>
            <p className="onset-lage-sentence">{overallSentence(summary)}</p>

            <div className="onset-horizon-grid">
              {ONSET_HORIZONS.map((horizon) => {
                const hs = summary.horizons[horizon];
                const horizonChip = VERDICT_CHIP[hs.verdict];
                return (
                  <div
                    className={`onset-horizon onset-horizon-${horizon}`}
                    key={horizon}
                    data-onset-horizon={horizon}
                    data-onset-verdict={hs.verdict}
                    style={{ borderTopColor: ONSET_HORIZON_COLORS[horizon] }}
                  >
                    <div className="onset-horizon-top">
                      <span className="onset-horizon-label">in {horizon} min</span>
                      <span className={`chip ${horizonChip.cls}`}>{horizonChip.label}</span>
                    </div>
                    <div className="onset-horizon-value" data-onset-range={horizon}>
                      {rangePct(hs.min, hs.max)}
                    </div>
                    <div className="onset-horizon-models">
                      LightGBM {pct(hs.lightgbm)} · XGBoost {pct(hs.xgboost)}
                    </div>
                    <div className="onset-horizon-ref">
                      typisch {pct(hs.baseRate)} · Schwelle ≈ {wholePct(hs.thresholdLower)}{" "}
                      <span className="muted">(vorläufig)</span>
                    </div>
                  </div>
                );
              })}
            </div>

            <ul className="onset-facts" aria-label="Kurzfassung der Onset-Prognose">
              <li>
                <span className="onset-fact-label">Jetzt (60 min)</span>
                <span className="onset-fact-value">
                  {rangePct(summary.horizons[60].min, summary.horizons[60].max)} · Mittel{" "}
                  {pct(summary.horizons[60].mean)}
                </span>
              </li>
              <li>
                <span className="onset-fact-label">Tendenz seit 1 h (60 min)</span>
                <span className="onset-fact-value">
                  {holdout60 ? trendLine(holdout60, historyReady) : "–"}
                </span>
              </li>
              <li>
                <span className="onset-fact-label">24-h-Hoch (60 min)</span>
                <span className="onset-fact-value">
                  {!historyReady
                    ? "wird berechnet …"
                    : holdout60 && holdout60.max24h !== null && holdout60.max24hMs !== null
                      ? `${pct(holdout60.max24h)} · ${fmtUtc(holdout60.max24hMs)}`
                      : "keine gültigen Werte"}
                </span>
              </li>
              <li>
                <span className="onset-fact-label">Modellspanne aktuell</span>
                <span className="onset-fact-value">{agreementText(summary)}</span>
              </li>
            </ul>

            <p className="onset-outdoor-note">
              Für draußen: Das ist die Wahrscheinlichkeit eines Substurm-Onsets irgendwo im
              Polarlichtoval – keine lokale Sichtvorhersage. Die Schwelle ist das vorläufige
              5-%-Alarmbudget, kein amtlicher Alarm. Basisraten Kalibrierfenster: 15 min {pct(baseRates[15])}{" "}
              · 30 min {pct(baseRates[30])} · 60 min {pct(baseRates[60])}.
            </p>
          </div>

          <details className="onset-details">
            <summary>
              Werte, Schwellen und Prüfdetails
              <MaterialIcon name="expand_more" className="disclosure-icon" />
            </summary>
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
            <p className="muted">
              Schwellen für p ≥ Schwelle (5-%-Alarmbudget, vorläufig): {thresholdLine}. Es ist kein
              operativer Betriebspunkt festgelegt; die Kachel vergleicht mit der unteren der beiden
              Schwellen je Horizont. Rohe Margins (LightGBM / XGBoost): {rawLine}.
            </p>
            <p className="muted onset-holdout-line">
              Kalibrierfenster {calibrationDateRange} (v5, {" "}
              {holdoutSummary.rows.toLocaleString("de-DE")} Ausgabeminuten, Modelle darauf kalibriert):
              TSS {fmtNum(holdoutSummary.tssMin, 3)}–{fmtNum(holdoutSummary.tssMax, 3)} · Brier{" "}
              {fmtNum(holdoutSummary.brierMin, 3)}–{fmtNum(holdoutSummary.brierMax, 3)} ·
              Kalibrierfehler ECE {pct(holdoutSummary.eceMin, 2)}–{pct(holdoutSummary.eceMax, 2)} ·
              Testfenster 2026-11 bis 2027-10 gesperrt · Details im Tab „Prüfung“.
            </p>
            <div className="table-scroll onset-holdout-table-wrap">
              <table
                className="onset-holdout-table"
                aria-label="Kalibrierfenster-Kennzahlen der Onset-Modelle"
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
              Kalibrierfenster {calibrationDateRange} (UTC): Werte stammen aus demselben Fenster, in
              dem die v5-Modelle kalibriert und die Schwellen gewählt wurden; sie sind daher keine
              unabhängige Holdout-Leistung. Das chronologische Testfenster 2026-11-01 bis 2027-10-31
              bleibt bis zur einmaligen Endauswertung gesperrt (Labels fehlen noch). TSS bei
              TSS-optimaler Schwelle (sehr niedrig, daher viele Fehlalarme); Brier ist
              schwellenunabhängig. ECE = mittlerer Kalibrierfehler über 10 Wahrscheinlichkeits-Bins,
              max. Abw. = größter Bin-Abstand. PR-AUC, HSS, Betriebspunkte (1 %/5 % Alarmbudget) und
              Fehlalarme pro Tag stehen im Tab „Prüfung“.
            </p>
            <p className="muted onset-note">{status.inputsText}</p>
            <p className="muted onset-note">{status.modelNote}</p>
          </details>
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
          {status.status === "model_error" && modelState === "error" ? (
            <button
              type="button"
              className="btn-with-icon onset-retry"
              onClick={onRetryModels}
            >
              <MaterialIcon name="refresh" />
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
