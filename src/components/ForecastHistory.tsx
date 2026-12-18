"use client";

import { useMemo } from "react";
import ReliabilityDiagram from "@/components/ReliabilityDiagram";
import {
  calculateCalibration,
  type ForecastHistoryEntry,
  type ForecastOutcome,
} from "@/lib/forecast-history";

function fmtPercent(value: number): string {
  return `${(value * 100).toLocaleString("de-DE", { maximumFractionDigits: 1 })} %`;
}

function fmtTime(value: string): string {
  return new Date(value).toLocaleString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  }) + " UTC";
}

function outcomeLabel(outcome: ForecastHistoryEntry["outcome"]): string {
  if (outcome === "onset") return "Onset gemeldet";
  if (outcome === "none") return "Kein Onset gemeldet";
  if (outcome === "uncertain") return "Unsicher";
  return "Noch offen";
}

export default function ForecastHistory({
  entries,
  persistenceError,
  onOutcome,
  onClear,
}: {
  entries: ForecastHistoryEntry[];
  persistenceError: string | null;
  onOutcome: (id: string, outcome: Exclude<ForecastOutcome, null>) => void;
  onClear: () => void;
}) {
  const calibration = useMemo(() => calculateCalibration(entries), [entries]);

  return (
    <section id="verlauf" role="tabpanel" aria-labelledby="tab-verlauf">
      <div className="section-head">
        <div>
          <h2>Lokaler Prognoseverlauf</h2>
          <p className="muted">
            Wahrscheinlichkeiten und freiwillig erfasste Rückmeldungen bleiben in diesem Browser.
            Die Rückmeldungen sind nicht unabhängig verifiziert und werden nicht hochgeladen.
          </p>
        </div>
      </div>

      {persistenceError ? <div className="alert error">{persistenceError}</div> : null}

      <div className="two-col">
        <div className="card">
          <div className="section-head">
            <h3>Rückblick</h3>
            <button
              type="button"
              onClick={onClear}
              disabled={entries.length === 0 && !persistenceError}
            >
              Lokalen Verlauf löschen
            </button>
          </div>
          {entries.length === 0 ? (
            <p className="muted">Nach der nächsten verfügbaren Prognose erscheint hier ein Eintrag.</p>
          ) : (
            <div className="history-list">
              {entries.slice(0, 100).map((entry) => {
                const ended = Date.now() >= Date.parse(entry.windowEnd);
                return (
                  <article className="history-entry" key={entry.id}>
                    <div className="history-entry-head">
                      <strong>{fmtPercent(entry.probability)}</strong>
                      <span className="muted">{outcomeLabel(entry.outcome)}</span>
                    </div>
                    <div className="muted">
                      {fmtTime(entry.windowStart)}–{fmtTime(entry.windowEnd)}
                    </div>
                    {entry.outcome === null && ended ? (
                      <div className="history-actions">
                        <button type="button" onClick={() => onOutcome(entry.id, "onset")}>
                          Onset beobachtet
                        </button>
                        <button type="button" onClick={() => onOutcome(entry.id, "none")}>
                          Kein Onset
                        </button>
                        <button type="button" onClick={() => onOutcome(entry.id, "uncertain")}>
                          Unsicher
                        </button>
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
          <p className="muted">
            Maximal 500 Zeitfenster werden lokal gespeichert. Die Anzeige fasst Aktualisierungen
            innerhalb desselben 5-Minuten-Fensters zusammen.
          </p>
        </div>

        <div className="card">
          <h3>Kalibrierung der eigenen Rückmeldungen</h3>
          <p className="muted">
            Nur als „Onset beobachtet“ oder „Kein Onset“ erfasste Zeitfenster gehen ein. Diese
            Selbstbeobachtung ersetzt keinen unabhängigen AL/SML-Rücktest.
          </p>
          <div className="history-score">
            <strong>{calibration.labeledCount}</strong>
            <span className="muted">ausgewertete Rückmeldungen</span>
            <strong>{calibration.brier === null ? "–" : fmtPercent(calibration.brier)}</strong>
            <span className="muted">Brier-Score (kleiner ist besser)</span>
          </div>
          {calibration.bins.length ? (
            <div className="reliability-layout">
              <ReliabilityDiagram
                label="Kalibrierungsdiagramm der lokal erfassten Rückmeldungen"
                points={calibration.bins.map((bin) => ({
                  predicted: bin.meanProbability,
                  observed: bin.observedRate,
                  lower95: bin.observedLower95,
                  upper95: bin.observedUpper95,
                }))}
              />
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Prognosebereich</th>
                      <th className="num">Zeitfenster</th>
                      <th className="num">Mittlere Prognose</th>
                      <th className="num">Gemeldete Onsets</th>
                      <th className="num">95-%-Intervall</th>
                    </tr>
                  </thead>
                  <tbody>
                    {calibration.bins.map((bin) => (
                      <tr key={bin.from}>
                        <td>{fmtPercent(bin.from)}–{fmtPercent(bin.to)}</td>
                        <td className="num">{bin.count}</td>
                        <td className="num">{fmtPercent(bin.meanProbability)}</td>
                        <td className="num">{fmtPercent(bin.observedRate)}</td>
                        <td className="num">
                          {fmtPercent(bin.observedLower95)}–{fmtPercent(bin.observedUpper95)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <p className="muted">Noch nicht genug beschriftete Zeitfenster für eine Kalibrierung.</p>
          )}
        </div>
      </div>
    </section>
  );
}
