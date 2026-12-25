"use client";

import OnsetVerificationPanel from "@/components/OnsetVerificationPanel";
import type { OnsetMonitoring } from "@/lib/substorm-onset-monitoring";
import type { OnsetVerification } from "@/lib/substorm-onset-verification";

function fmtNum(value: number | null, digits: number): string {
  if (value === null || !Number.isFinite(value)) return "–";
  return value.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtPct(value: number | null, digits = 1): string {
  if (value === null || !Number.isFinite(value)) return "–";
  return `${(value * 100).toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })} %`;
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

/**
 * Technical reliability and drift block: archive coverage, revision check against the
 * reconstruction, calibration range, input sanity, activity terciles and delayed AL
 * verification. Designed to live inside collapsed <details> so the outdoor glance stays
 * clean while the information remains available.
 */
export default function OnsetMonitoringPanel({
  monitoring,
  verification,
  verificationError = null,
}: {
  monitoring: OnsetMonitoring;
  verification: OnsetVerification | null;
  verificationError?: string | null;
}) {
  const c24 = monitoring.coverage24h;
  const c7 = monitoring.coverage7d;
  const c30 = monitoring.coverage30d;
  const revision = monitoring.revision;
  return (
    <div className="onset-monitor">
      <p className="muted onset-monitor-lead">
        Technische Qualitäts- und Driftprüfung der Onset-Kachel: Datenqualität, Quellen,
        Kalibrierbereich, Abweichung zum Rückblick und verzögerte AL-Prüfung. Keine vollständige
        Eingabe-Drift-Analyse (dafür fehlen der App Trainings-Quantile je Feature) und kein
        amtlicher Alarm.
      </p>
      <div className="onset-monitor-grid">
        <section className="onset-monitor-item">
          <h4>Archiv-Abdeckung</h4>
          {monitoring.archiveAvailable ? (
            <>
              <p>
                24 h: {c24.okRecords} gültige von {c24.records} Ausgaben (≈ {c24.expectedSlots}{" "}
                Slots à 15 min; {c24.missingSlots} fehlend). 7 d: {c7.okRecords}/{c7.records} · 30
                d: {c30.okRecords}/{c30.records}.
              </p>
              <p>
                Quellen im 30-d-Fenster: {c30.sources.length > 0 ? c30.sources.join(", ") : "–"} ·
                Wechsel: {c30.sourceSwitches} · mittleres Datenalter:{" "}
                {fmtNum(c30.meanDataAgeMinutes, 0)} min.
              </p>
              {monitoring.archiveUpdatedAtMs !== null ? (
                <p>
                  Archivstand: {fmtUtc(monitoring.archiveUpdatedAtMs)} · Aufbewahrung{" "}
                  {monitoring.archiveRetainedDays ?? 32} Tage · fehlende Läufe entstehen durch
                  Cron-Verzögerungen oder Ausfälle und werden nicht gefüllt.
                </p>
              ) : null}
            </>
          ) : (
            <p>
              {monitoring.archiveUnavailable
                ? "Archiv startet mit dem ersten Workflow-Lauf (Branch onset-log)."
                : monitoring.archiveError ?? "Archiv derzeit nicht verfügbar."}
            </p>
          )}
        </section>

        <section className="onset-monitor-item">
          <h4>Archiv gegen Rückblick</h4>
          {revision.matchedRecords > 0 ? (
            <p>
              {revision.matchedRecords} Ausgaben im Überlapp (±8 min) verglichen,{" "}
              {revision.valuesCompared} Werte: mittlere Abweichung{" "}
              <strong>{fmtNum(revision.meanAbsDiffPp, 2)} %-Punkte</strong>, Maximum{" "}
              {fmtNum(revision.maxAbsDiffPp, 2)} %-Punkte. Kleine Abweichungen entstehen durch
              spätere SWPC-Korrekturen; große Abweichungen sind ein Warnsignal.
            </p>
          ) : (
            <p>
              Noch kein Überlapp zwischen Archiv und 24-h-Rückblick (Archiv zu kurz, leer oder
              nicht verfügbar).
            </p>
          )}
          <p>
            Archiv-Mittel 60 min (24 h, beide Modelle):{" "}
            {fmtPct(monitoring.archiveMean24h[60])}.
          </p>
        </section>

        <section className="onset-monitor-item">
          <h4>Kalibrierung und Eingaben</h4>
          {monitoring.calibrationChecks.length > 0 ? (
            monitoring.calibrationOutOfRange === 0 ? (
              <p>
                Kalibrierbereich: Alle 6 aktuellen rohen Modellwerte liegen innerhalb der
                eingefrorenen Kalibrierstützstellen (Kalibrierregion 2023).
              </p>
            ) : (
              <p className="onset-monitor-warn">
                Kalibrierbereich: {monitoring.calibrationOutOfRange} von 6 aktuellen Werten liegen
                außerhalb der eingefrorenen Stützstellen (2023). Dort ist die Wahrscheinlichkeit
                am Rand der Kalibrierung und weniger belastbar.
              </p>
            )
          ) : (
            <p>Kalibrierbereich: derzeit keine aktuellen Wahrscheinlichkeiten verfügbar.</p>
          )}
          {monitoring.inputs ? (
            <p>
              Aktuell: Bt {fmtNum(monitoring.inputs.btLast, 2)} nT · Bz{" "}
              {fmtNum(monitoring.inputs.bzLast, 2)} nT · vx {fmtNum(monitoring.inputs.vxLast, 0)}{" "}
              km/s · Dichte {fmtNum(monitoring.inputs.densityLast, 2)} cm⁻³ · Newell 60 min{" "}
              {monitoring.inputs.newell60 !== null
                ? fmtNum(monitoring.inputs.newell60 / 1e6, 1) + " M"
                : "–"}{" "}
              · Aktivität: {monitoring.activityLevel ?? "–"}
              {monitoring.activityQuantiles
                ? ` (Terzile ${fmtNum(monitoring.activityQuantiles[0] / 1e6, 1)} / ${fmtNum(
                    monitoring.activityQuantiles[1] / 1e6,
                    1,
                  )} M)`
                : ""}
              .
            </p>
          ) : (
            <p>
              Keine aktuellen Eingabewerte verfügbar (z. B. weil die Kachel gerade keine Aussage
              liefert).
            </p>
          )}
          {monitoring.inputFlags.length > 0 ? (
            <p className="onset-monitor-warn">
              Auffällige Eingaben: {monitoring.inputFlags.join("; ")}.
            </p>
          ) : null}
        </section>

        <section className="onset-monitor-item">
          <h4>AL-Prüfung (OMNI, verzögert)</h4>
          <OnsetVerificationPanel verification={verification} error={verificationError} />
        </section>
      </div>
    </div>
  );
}
