"use client";

import {
  ONSET_HORIZONS,
  ONSET_MODEL_NAMES,
} from "@/lib/substorm-onset-features";
import { ONSET_MODEL_LABELS } from "@/lib/substorm-onset-models";
import type {
  OnsetVerification,
  OnsetVerificationMetrics,
} from "@/lib/substorm-onset-verification";

function fmtNum(value: number | null, digits: number): string {
  if (value === null || !Number.isFinite(value)) return "–";
  return value.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "–";
  return `${(value * 100).toLocaleString("de-DE", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  })} %`;
}

function fmtIso(iso: string | null): string {
  if (!iso) return "–";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "–";
  return (
    d.toLocaleString("de-DE", {
      day: "2-digit",
      month: "2-digit",
      year: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    }) + " UTC"
  );
}

/**
 * Compact rendering of the daily OMNI-AL verification result. Used in the history card
 * details and in the "Prüfung" tab. Clearly states when OMNI is delayed and no confirmed
 * AL onsets are available yet.
 */
export default function OnsetVerificationPanel({
  verification,
  error = null,
}: {
  verification: OnsetVerification | null;
  error?: string | null;
}) {
  if (!verification) {
    return (
      <p className="muted onset-verification-empty">
        {error ?? "Prüfdatei ist derzeit nicht verfügbar."}
      </p>
    );
  }
  const archiveInfo =
    verification.archive.records > 0 ? (
      <p className="muted onset-verification-meta">
        Archiv: {verification.archive.okRecords} gültige von {verification.archive.records}{" "}
        Ausgaben
        {verification.archive.firstIssue && verification.archive.lastIssue
          ? ` (${fmtIso(verification.archive.firstIssue)} bis ${fmtIso(verification.archive.lastIssue)})`
          : ""}
        {" · "}bestätigte AL-Onsets im Archivzeitraum: {verification.counts.observedOnsets}
        {verification.omni.firstAl && verification.omni.lastAl
          ? ` · OMNI-AL verfügbar: ${fmtIso(verification.omni.firstAl)} bis ${fmtIso(verification.omni.lastAl)}`
          : " · OMNI-AL noch nicht verfügbar"}
      </p>
    ) : null;

  if (verification.status === "no_archive") {
    return (
      <div className="onset-verification">
        <p className="muted">
          Noch keine gültigen archivierten Ausgaben für die AL-Prüfung. Der 15-Minuten-Workflow
          legt das Archiv an; die tägliche Prüfung erscheint danach hier.
        </p>
      </div>
    );
  }

  if (verification.status === "omni_unavailable") {
    return (
      <div className="onset-verification">
        <p className="muted">
          Die OMNI-AL-Daten konnten im letzten Prüflauf nicht geladen werden. Die nächste
          tägliche Prüfung versucht es erneut.
          {verification.error ? ` Fehler: ${verification.error}` : ""}
        </p>
        {archiveInfo}
      </div>
    );
  }

  if (verification.status === "no_omni_coverage") {
    return (
      <div className="onset-verification">
        <p className="muted">
          Für den bisherigen Archivzeitraum liegen noch keine vollständigen OMNI-AL-Daten vor.
          OMNI ist kein Echtzeitdienst und wird verzögert nachgeliefert; bestätigte AL-Onsets
          und Kennzahlen erscheinen automatisch, sobald die tägliche Prüfung den Zeitraum
          abdeckt. Bis dahin werden bewusst keine Trefferzahlen geschätzt.
        </p>
        {archiveInfo}
      </div>
    );
  }

  const windowNames = ["7d", "30d", "all"] as const;
  const labels: Record<(typeof windowNames)[number], string> = {
    "7d": "7 Tage",
    "30d": "30 Tage",
    all: "gesamt",
  };
  const metricsRows = (windowName: (typeof windowNames)[number]) =>
    ONSET_MODEL_NAMES.flatMap((model) =>
      ONSET_HORIZONS.map((horizon) => {
        const metrics: OnsetVerificationMetrics =
          verification.windows[windowName].models[model][horizon];
        const falseShare =
          metrics.precision === null || !Number.isFinite(metrics.precision)
            ? null
            : 1 - metrics.precision;
        return { model, horizon, metrics, falseShare };
      }),
    );
  return (
    <div className="onset-verification">
      <p className="muted">
        Täglich mit OMNI-1-min-AL ausgewertet (Newell &amp; Gjerloev 2011; Labels im Fenster
        [Ausgabezeit, Ausgabezeit + Horizont)). OMNI ist verzögert; Erdezeit der Ausgabe ist
        die kausale L1-Verschiebung der Kachel, die Zuordnung zu OMNI kann um wenige Minuten
        abweichen.
      </p>
      {verification.status === "too_few_samples" ? (
        <p className="muted">
          Erste auswertbare Ausgaben: 15 min {verification.counts.evaluatedByHorizon[15]}, 30
          min {verification.counts.evaluatedByHorizon[30]}, 60 min{" "}
          {verification.counts.evaluatedByHorizon[60]} (mindestens 24 je Horizont für
          Kennzahlen). Bestätigte AL-Onsets im Archivzeitraum:{" "}
          {verification.counts.observedOnsets}.
        </p>
      ) : null}
      <div className="onset-verification-windows">
        {windowNames.map((name) => (
          <div className="onset-verification-window" key={name}>
            <h5 className="onset-verification-window-title">{labels[name]}</h5>
            <div className="table-scroll onset-verification-table-wrap">
              <table
                className="onset-verification-table"
                aria-label={`AL-Prüfung der archivierten Onset-Prognosen, ${labels[name]}`}
              >
                <thead>
                  <tr>
                    <th scope="col">Modell</th>
                    <th scope="col">H</th>
                    <th scope="col" className="num">
                      n
                    </th>
                    <th scope="col" className="num">
                      Brier
                    </th>
                    <th scope="col" className="num">
                      Treffer
                    </th>
                    <th scope="col" className="num">
                      Fehlalarm
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {metricsRows(name).map(({ model, horizon, metrics, falseShare }) => (
                    <tr key={`${name}-${model}-${horizon}`}>
                      <th scope="row">{ONSET_MODEL_LABELS[model]}</th>
                      <td>{horizon} min</td>
                      <td className="num">{metrics.n}</td>
                      <td className="num">{fmtNum(metrics.brier, 3)}</td>
                      <td className="num">{fmtPct(metrics.hitRate)}</td>
                      <td className="num">{fmtPct(falseShare)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>
      <p className="muted onset-verification-note">
        Treffer = Anteil bestätigter AL-Onsets mit p ≥ vorläufiger 5-%-Alarmbudget-Schwelle;
        Fehlalarm = Anteil der Alarme ohne Onset im Zielfenster. Grundlage sind nur Ausgaben mit
        vollständiger OMNI-AL-Abdeckung des Fensters; Kennzahlen sind rolling und keine neue
        Holdout-Auswertung. Stand der Prüfung: {fmtIso(verification.generatedAt)}.
      </p>
      {archiveInfo}
    </div>
  );
}
