"use client";

import Link from "next/link";
import modelValRaw from "../../public/data/validation-model.json";
import ovalAllRaw from "../../public/data/validation-oval-satellite-all.json";
import liveOpRaw from "../../public/data/validation-live-operational.json";
import groundValRaw from "../../public/data/validation-ground-substorm.json";

interface Stats {
  bias: number;
  mae: number;
  rmse: number;
}

interface EvalMetrics {
  n: number;
  baseRate: number;
  auc: number;
  brier: number;
  tpr: number;
  fpr: number;
  precision: number;
  tss: number;
  alertHours?: number;
  events?: {
    evaluableOnsets: number;
    hits: number;
    hitRate: number;
    leadMedianMin: number;
    falseAlertEpisodes: number;
    falseAlertEpisodesPerDay: number;
  };
}

interface SweepRow {
  threshold: number;
  tpr: number;
  fpr: number;
  precision: number;
  tss: number;
  hitRateEventsAl: number;
  hitRateEventsSml: number;
  falseAlertEpisodesPerDayAl: number;
  falseAlertEpisodesPerDaySml: number;
  leadMedianMin: number;
}

interface YearRow {
  candidate: { AL: EvalMetrics; SML: EvalMetrics };
  previous: { AL: EvalMetrics; SML: EvalMetrics };
}

interface ModelValidation {
  modelInUse: string;
  primaryThreshold: number;
  split: { train: number[]; validation: number[]; test: number[] };
  candidate: {
    training: { period: string; samples: number; baseRate: number };
    test: { threshold: number; AL: EvalMetrics; SML: EvalMetrics };
    testMatchedThreshold: { threshold: number; AL: EvalMetrics; SML: EvalMetrics } | null;
    byYearTest: Record<string, YearRow>;
    thresholdSweep: Record<string, SweepRow>;
  };
  previousModel: {
    test: { threshold: number; AL: EvalMetrics; SML: EvalMetrics };
  };
  decision: { replaced: boolean; rule: string };
}

interface OvalGroup {
  nSectors: number;
  equatorward: Stats;
  poleward: Stats;
  width: Stats;
  diffuseBoundary: Stats;
  widthVsDiffuse: Stats;
  observedAlMean?: number;
  modelAlMean?: number;
  times?: number;
}

interface OvalAll {
  generatedAt?: string;
  period: { firstDay: string; lastDay: string; daysWithWicFiles: number; daysEvaluated: number };
  counts: {
    satelliteDays: number;
    satelliteRows: number;
    evaluatedRows: number;
    excludedNoBoundary: number;
    sectorPairs: number;
    clampedTimes: number;
  };
  overall: OvalGroup & {
    times: number;
    meanSatellite: { equatorwardLat: number; polewardLat: number; width: number };
    meanModel: { equatorwardLat: number; polewardLat: number; width: number; diffuseLat: number; diffuseWidth: number };
    clampedTimes: number;
  };
  byActivity: (OvalGroup & { label: string })[];
  bySector: (OvalGroup & { label?: string; sector: string })[];
  diffuseComparison: {
    overall: {
      equatorward: Stats;
      diffuse: Stats;
      biasReduction: number;
      maeReduction: number;
    };
  };
  coordinateComparison: {
    change: Record<"equatorward" | "poleward" | "width" | "diffuseBoundary", Stats>;
  };
  meta: {
    approximation: {
      validation: {
        points: number;
        cgmLatDeg: { meanAbs: number; maxAbs: number };
        cgmMltHours: { meanAbs: number; maxAbs: number };
      };
    };
  };
}

interface LiveOpSummary {
  n?: number;
  baseRate?: number;
  auc?: number;
  brier?: number;
  tpr?: number;
  fpr?: number;
  precision?: number;
  tss?: number;
  events?: {
    evaluableOnsets: number;
    hits: number;
    hitRate: number;
    leadMedianMin: number;
    falseAlertEpisodesPerDay: number;
  };
}

interface LiveOp {
  generatedAt?: string | null;
  status: string;
  description?: string;
  model?: { version?: string };
  log?: { lines?: number; used?: number };
  summary?: LiveOpSummary | null;
  thresholdSweep?: unknown[];
}

interface GroundVal {
  year: number;
  stations: { code: string; name: string; geomagLatitude: number; validFraction: number }[];
  method: { matchWindowMin: number; minStations: number };
  alOnsetsEvaluable: number;
  groundOnsetsEvaluable: number;
  matchedAlOnsets: number;
  hitRate: number | null;
  matchedGroundOnsets: number;
  precision: number | null;
  offsetMedianMin: number | null;
  correlationIlAl: number | null;
  coverage: { validIlFraction: number };
}

const modelVal = modelValRaw as unknown as ModelValidation;
const ovalAll = ovalAllRaw as unknown as OvalAll;
const liveOp = liveOpRaw as unknown as LiveOp;
const groundVal = groundValRaw as unknown as GroundVal;

function fmt(x: number, digits = 1): string {
  return x.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function pct(x: number, digits = 1): string {
  return `${fmt(x * 100, digits)} %`;
}

function signed(x: number, digits = 1): string {
  return `${x >= 0 ? "+" : "−"}${fmt(Math.abs(x), digits)}`;
}

const sweepRows: SweepRow[] = Object.values(modelVal.candidate.thresholdSweep).sort(
  (a, b) => a.threshold - b.threshold,
);
const current = modelVal.candidate.test;
const previous = modelVal.previousModel.test;
const matched = modelVal.candidate.testMatchedThreshold;
const ov = ovalAll.overall;

export default function ValidationTab({
  threshold,
  onThresholdChange,
}: {
  threshold: number;
  onThresholdChange: (t: number) => void;
}) {
  const rowAtThreshold =
    sweepRows.find((r) => Math.abs(r.threshold - threshold) < 1e-9) ?? sweepRows[0];
  const alEvents = current.AL.events;
  const smlEvents = current.SML.events;
  const prevAlEvents = previous.AL.events;

  return (
    <section id="pruefung" role="tabpanel" aria-labelledby="tab-pruefung">
      <div className="section-head">
        <div>
          <h2>Prüfung und Validierung</h2>
          <p className="muted">
            Gemessene Güte der Modelle außerhalb des Trainingszeitraums. Alle Zahlen stammen aus
            den Prüfskripten im Repository (Details in VALIDATION.md).
          </p>
        </div>
      </div>

      <div className="card">
        <div className="section-head" style={{ marginBottom: 4 }}>
          <h3>Wahrscheinlichkeitsmodell (logistische Regression)</h3>
          <span className="muted">
            Training {modelVal.split.train[0]}–{modelVal.split.train[modelVal.split.train.length - 1]} · Test{" "}
            {modelVal.split.test[0]}–{modelVal.split.test[modelVal.split.test.length - 1]}
          </span>
        </div>
        <p className="muted">
          Training auf {fmt(modelVal.candidate.training.samples, 0)} 5-Minuten-Beispielen mit
          AL-Onsets (Newell &amp; Gjerloev 2011). Die Jahre{" "}
          {modelVal.split.validation[0]}–{modelVal.split.validation[modelVal.split.validation.length - 1]}{" "}
          dienten nur zur Wahl der Schwelle. Getestet wurde auf{" "}
          {fmt(current.AL.n, 0)} Beispielen in {modelVal.split.test.join(", ")}; die Basisrate
          (Onset in den nächsten 60 min) liegt bei {pct(current.AL.baseRate)}.
        </p>
        <div className="grid grid-3" style={{ marginTop: 10 }}>
          <div className="card" style={{ background: "var(--panel-2)" }}>
            <div className="card-label">ROC-AUC (AL / SML)</div>
            <div className="big" style={{ fontSize: "1.7rem" }}>
              {fmt(current.AL.auc, 3)} / {fmt(current.SML.auc, 3)}
            </div>
          </div>
          <div className="card" style={{ background: "var(--panel-2)" }}>
            <div className="card-label">Brier-Score (AL)</div>
            <div className="big" style={{ fontSize: "1.7rem" }}>{fmt(current.AL.brier, 3)}</div>
          </div>
          <div className="card" style={{ background: "var(--panel-2)" }}>
            <div className="card-label">Erkannte Onsets bei Schwelle 0,5 (AL / SML)</div>
            <div className="big" style={{ fontSize: "1.7rem" }}>
              {alEvents ? pct(alEvents.hitRate) : "–"} / {smlEvents ? pct(smlEvents.hitRate) : "–"}
            </div>
          </div>
        </div>

        <h3 style={{ marginTop: 16 }}>Wahl der Schwelle</h3>
        <p className="muted">
          Die Wahrscheinlichkeit ist ein fortlaufender Wert. Eine Schwelle legt fest, ab wann
          ein Alarm gilt. Tiefere Schwellen erkennen mehr Onsets, erzeugen aber mehr
          Fehlalarme. Die Tabelle zeigt den Testzeitraum{" "}
          {modelVal.split.test[0]}–{modelVal.split.test[modelVal.split.test.length - 1]}.
        </p>
        <div className="controls">
          <label>
            Schwelle
            <select
              value={threshold}
              onChange={(e) => onThresholdChange(Number(e.target.value))}
              aria-label="Wahrscheinlichkeitsschwelle wählen"
            >
              {sweepRows.map((r) => (
                <option key={r.threshold} value={r.threshold}>
                  {fmt(r.threshold, 1)} ({pct(r.hitRateEventsAl, 0)} erkannt, {fmt(r.falseAlertEpisodesPerDayAl, 2)} Fehlalarme/Tag)
                </option>
              ))}
            </select>
          </label>
          {rowAtThreshold ? (
            <span className="pill">
              Schwelle {fmt(rowAtThreshold.threshold, 1)}: {pct(rowAtThreshold.hitRateEventsAl)} der Onsets erkannt ·{" "}
              {fmt(rowAtThreshold.falseAlertEpisodesPerDayAl, 2)} Fehlalarm-Episoden pro Tag (AL)
            </span>
          ) : null}
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Schwelle</th>
                <th className="num">Trefferquote AL (Onsets)</th>
                <th className="num">Fehlalarme/Tag AL</th>
                <th className="num">Trefferquote SML (Onsets)</th>
                <th className="num">Fehlalarme/Tag SML</th>
                <th className="num">TPR (5-min-Schritte)</th>
                <th className="num">FPR (5-min-Schritte)</th>
                <th className="num">Vorlaufzeit Median</th>
              </tr>
            </thead>
            <tbody>
              {sweepRows.map((r) => (
                <tr
                  key={r.threshold}
                  style={
                    Math.abs(r.threshold - threshold) < 1e-9
                      ? { background: "rgba(110,168,255,0.10)" }
                      : undefined
                  }
                >
                  <td>
                    <button
                      type="button"
                      className={`chip${Math.abs(r.threshold - threshold) < 1e-9 ? " active" : ""}`}
                      onClick={() => onThresholdChange(r.threshold)}
                    >
                      {fmt(r.threshold, 1)}
                    </button>
                  </td>
                  <td className="num">{pct(r.hitRateEventsAl)}</td>
                  <td className="num">{fmt(r.falseAlertEpisodesPerDayAl, 2)}</td>
                  <td className="num">{pct(r.hitRateEventsSml)}</td>
                  <td className="num">{fmt(r.falseAlertEpisodesPerDaySml, 2)}</td>
                  <td className="num">{pct(r.tpr)}</td>
                  <td className="num">{pct(r.fpr)}</td>
                  <td className="num">{fmt(r.leadMedianMin, 0)} min</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted" style={{ marginTop: 8 }}>
          Trefferquote auf Onset-Ebene: Anteil der Onsets mit mindestens einem Alarm in den 60
          Minuten davor. TPR/FPR: Anteil der positiven/negativen 5-Minuten-Schritte mit Alarm.
          Eine Fehlalarm-Episode ist eine zusammenhängende Alarmphase ohne Onset innerhalb der
          nächsten 60 Minuten. Die Vorlaufzeit ist auf 60 Minuten begrenzt.
        </p>

        <h3 style={{ marginTop: 16 }}>Langjähriges Training gegen das frühere Modell</h3>
        <p className="muted">
          Das bisherige Modell (Version 2.0.0) war auf 2001–2013 trainiert. Das neue Modell
          (Version {modelVal.modelInUse === "long" ? "3.0.0" : "2.0.0"}) nutzt{" "}
          {modelVal.split.train[0]}–{modelVal.split.train[modelVal.split.train.length - 1]}.
          Beide wurden auf denselben Testjahren{" "}
          {modelVal.split.test[0]}–{modelVal.split.test[modelVal.split.test.length - 1]} bei
          Schwelle 0,5 geprüft.
        </p>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Modell</th>
                <th className="num">AUC AL / SML</th>
                <th className="num">Brier AL</th>
                <th className="num">Erkannte AL-Onsets</th>
                <th className="num">Erkannte SML-Onsets</th>
                <th className="num">Fehlalarme/Tag AL</th>
                <th className="num">Fehlalarme/Tag SML</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Neu (Training {modelVal.split.train[0]}–{modelVal.split.train[modelVal.split.train.length - 1]})</td>
                <td className="num">{fmt(current.AL.auc, 3)} / {fmt(current.SML.auc, 3)}</td>
                <td className="num">{fmt(current.AL.brier, 4)}</td>
                <td className="num">{alEvents ? `${pct(alEvents.hitRate)} (${alEvents.hits}/${alEvents.evaluableOnsets})` : "–"}</td>
                <td className="num">{smlEvents ? pct(smlEvents.hitRate) : "–"}</td>
                <td className="num">{alEvents ? fmt(alEvents.falseAlertEpisodesPerDay, 3) : "–"}</td>
                <td className="num">{smlEvents ? fmt(smlEvents.falseAlertEpisodesPerDay, 3) : "–"}</td>
              </tr>
              <tr>
                <td>Bisher (Version 2.0.0, Training 2001–2013)</td>
                <td className="num">{fmt(previous.AL.auc, 3)} / {fmt(previous.SML.auc, 3)}</td>
                <td className="num">{fmt(previous.AL.brier, 4)}</td>
                <td className="num">{prevAlEvents ? `${pct(prevAlEvents.hitRate)} (${prevAlEvents.hits}/${prevAlEvents.evaluableOnsets})` : "–"}</td>
                <td className="num">{previous.SML.events ? pct(previous.SML.events.hitRate) : "–"}</td>
                <td className="num">{prevAlEvents ? fmt(prevAlEvents.falseAlertEpisodesPerDay, 3) : "–"}</td>
                <td className="num">{previous.SML.events ? fmt(previous.SML.events.falseAlertEpisodesPerDay, 3) : "–"}</td>
              </tr>
              {matched ? (
                <tr>
                  <td>Neu bei gleichem Alarmvolumen (Schwelle {fmt(matched.threshold, 3)})</td>
                  <td className="num">{fmt(matched.AL.auc, 3)} / {fmt(matched.SML.auc, 3)}</td>
                  <td className="num">{fmt(matched.AL.brier, 4)}</td>
                  <td className="num">{matched.AL.events ? `${pct(matched.AL.events.hitRate)} (${matched.AL.events.hits}/${matched.AL.events.evaluableOnsets})` : "–"}</td>
                  <td className="num">{matched.SML.events ? pct(matched.SML.events.hitRate) : "–"}</td>
                  <td className="num">{matched.AL.events ? fmt(matched.AL.events.falseAlertEpisodesPerDay, 3) : "–"}</td>
                  <td className="num">{matched.SML.events ? fmt(matched.SML.events.falseAlertEpisodesPerDay, 3) : "–"}</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <p className="muted" style={{ marginTop: 8 }}>
          Das neue Modell hat auf den Testjahren {modelVal.split.test[0]}–{" "}
          {modelVal.split.test[modelVal.split.test.length - 1]} eine leicht höhere
          Rangordnungsgüte und erkennt bei Schwelle 0,5{" "}
          {alEvents && prevAlEvents
            ? ` mehr Onsets (${pct(alEvents.hitRate)} gegen ${pct(prevAlEvents.hitRate)})`
            : " mehr Onsets"}
          , mit etwas mehr Fehlalarm-Episoden pro Tag ({" "}
          {alEvents ? fmt(alEvents.falseAlertEpisodesPerDay, 2) : "–"} gegen{" "}
          {prevAlEvents ? fmt(prevAlEvents.falseAlertEpisodesPerDay, 2) : "–"}). Bei gleichem
          Alarmvolumen ist der Unterschied klein. Die Schwelle für gleiches Alarmvolumen wurde
          auf den Prüfjahren {modelVal.split.validation.join("–")} gewählt und dann unverändert
          auf den Test angewandt. Training und Test nutzen für 2019–2024 ACE-Echtzeitdaten
          (2019) und WDC Kyoto AL (2019–2024), weil CDAWeb nicht erreichbar war; die übrigen
          Jahre stammen aus OMNI.
        </p>

        <h3 style={{ marginTop: 16 }}>Ergebnis je Testjahr (Schwelle 0,5, AL)</h3>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Jahr</th>
                <th className="num">AUC</th>
                <th className="num">Basisrate</th>
                <th className="num">Erkannte AL-Onsets</th>
                <th className="num">Erkannte SML-Onsets</th>
                <th className="num">Fehlalarme/Tag AL</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(modelVal.candidate.byYearTest).map(([year, row]) => (
                <tr key={year}>
                  <td>{year}</td>
                  <td className="num">{fmt(row.candidate.AL.auc, 3)}</td>
                  <td className="num">{pct(row.candidate.AL.baseRate)}</td>
                  <td className="num">{row.candidate.AL.events ? pct(row.candidate.AL.events.hitRate) : "–"}</td>
                  <td className="num">{row.candidate.SML.events ? pct(row.candidate.SML.events.hitRate) : "–"}</td>
                  <td className="num">{row.candidate.AL.events ? fmt(row.candidate.AL.events.falseAlertEpisodesPerDay, 3) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted" style={{ marginTop: 8 }}>
          Einzeljahre schwanken stark: {modelVal.split.test.join(", ")}. Der Rücktest des
          früheren Modells auf 2002–2004 (Schwelle 0,5: 34 % der Onsets erkannt, 0,31
          Fehlalarm-Episoden pro Tag, Median-Vorlaufzeit 56 min) bleibt als frühere Prüfung in
          VALIDATION.md erhalten.
        </p>

        <h3 style={{ marginTop: 16 }}>Operative Prüfung im Live-Betrieb</h3>
        {liveOp.status === "ok" && liveOp.summary ? (
          <>
            <p className="muted">
              Protokollierte Live-Vorhersagen aus dem L1-Sonnenwind, verglichen mit AL-Onsets aus
              OMNI. Zeitraum seit {liveOp.generatedAt ? new Date(liveOp.generatedAt).toLocaleDateString("de-DE", { timeZone: "UTC" }) : "–"} ·{" "}
              {fmt(liveOp.summary.n ?? 0, 0)} Vorhersagen · Modell {liveOp.model?.version ?? "–"}.
            </p>
            <dl className="kv">
              <dt>ROC-AUC</dt>
              <dd>{liveOp.summary.auc !== undefined ? fmt(liveOp.summary.auc, 3) : "–"}</dd>
              <dt>Brier-Score</dt>
              <dd>{liveOp.summary.brier !== undefined ? fmt(liveOp.summary.brier, 4) : "–"}</dd>
              <dt>Erkannte AL-Onsets (Schwelle 0,5)</dt>
              <dd>
                {liveOp.summary.events
                  ? `${pct(liveOp.summary.events.hitRate)} (${liveOp.summary.events.hits}/${liveOp.summary.events.evaluableOnsets})`
                  : "–"}
              </dd>
              <dt>Fehlalarm-Episoden pro Tag</dt>
              <dd>
                {liveOp.summary.events
                  ? fmt(liveOp.summary.events.falseAlertEpisodesPerDay, 2)
                  : "–"}
              </dd>
              <dt>Vorlaufzeit Median</dt>
              <dd>
                {liveOp.summary.events ? `${fmt(liveOp.summary.events.leadMedianMin, 0)} min` : "–"}
              </dd>
            </dl>
            <p className="muted">
              Erdezeit = L1-Zeitpunkt plus geschätzte Laufzeit. OMNI ist auf die Magnetopause
              verschoben; die Zuordnung ist deshalb eine Näherung. Es werden nur Vorhersagen
              bewertet, deren 60-Minuten-Fenster vollständig in OMNI vorliegt.
            </p>
          </>
        ) : (
          <p className="muted">
            {liveOp.generatedAt
              ? `Der Workflow läuft, aber es liegen noch zu wenige auswertbare Vorhersagen vor (${liveOp.log?.used ?? 0} bewertet).`
              : "Noch keine Daten."}{" "}
            Ein GitHub-Actions-Workflow protokolliert die Live-Vorhersage alle 15 Minuten und
            wertet sie täglich gegen AL-Onsets aus. Die ersten Kennzahlen erscheinen hier, sobald
            genügend Vorhersagen mit vollständigem 60-Minuten-Fenster vorliegen. Der Workflow
            muss im Repository einmal gelaufen sein und Schreibrechte für den
            Workflow-Token haben; bis dahin zeigt dieser Abschnitt keine Zahlen.
          </p>
        )}
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <div className="section-head" style={{ marginBottom: 4 }}>
          <h3>Bodenbasierte Substurmerkennung: Breitengrad-Ring</h3>
          <span className="muted">Testjahr {groundVal.year}</span>
        </div>
        <p className="muted">
          Sieben INTERMAGNET-Magnetometer bei 63–69° geomagnetischer Breite (Alaska, Kanada,
          Grönland, Skandinavien). IL ist die untere Einhüllende von ΔX über die Stationen
          (mindestens {groundVal.method.minStations} Stationen); Onsets folgen denselben Regeln
          wie für AL (Newell &amp; Gjerloev 2011). Verglichen mit den AL-Onsets aus OMNI im Jahr{" "}
          {groundVal.year}; ein Treffer liegt vor, wenn ein Boden-Onset innerhalb von ±
          {groundVal.method.matchWindowMin} min um einen AL-Onset liegt.
        </p>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Kennzahl</th>
                <th className="num">Wert</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Erkannte AL-Onsets (±{groundVal.method.matchWindowMin} min)</td>
                <td className="num">
                  {groundVal.hitRate !== null ? pct(groundVal.hitRate) : "–"} (
                  {groundVal.matchedAlOnsets}/{groundVal.alOnsetsEvaluable})
                </td>
              </tr>
              <tr>
                <td>Boden-Onsets mit AL-Onset (±{groundVal.method.matchWindowMin} min)</td>
                <td className="num">
                  {groundVal.precision !== null ? pct(groundVal.precision) : "–"} (
                  {groundVal.matchedGroundOnsets}/{groundVal.groundOnsetsEvaluable})
                </td>
              </tr>
              <tr>
                <td>Korrelation IL–AL</td>
                <td className="num">
                  {groundVal.correlationIlAl !== null ? fmt(groundVal.correlationIlAl, 2) : "–"}
                </td>
              </tr>
              <tr>
                <td>Median Zeitversatz Boden minus AL</td>
                <td className="num">
                  {groundVal.offsetMedianMin !== null
                    ? `${fmt(groundVal.offsetMedianMin, 0)} min`
                    : "–"}
                </td>
              </tr>
              <tr>
                <td>Gültige IL-Minuten</td>
                <td className="num">{pct(groundVal.coverage.validIlFraction)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="muted" style={{ marginTop: 8 }}>
          Stationen:{" "}
          {groundVal.stations
            .map((s) => `${s.code} (${fmt(s.geomagLatitude, 1)}°, ${pct(s.validFraction, 0)} gültig)`)
            .join(", ")}
          . Der Ring deckt Europa bis Alaska ab; Lücken in Asien und auf der Südhalbkugel sowie
          einzelne fehlende oder verspätete Stationen senken die Trefferquote. Ein Boden-Onset
          wird erst nach etwa 30 min Bestätigungszeit gemeldet und ist keine Vorhersage.
        </p>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h3>Gegenprobe: Stürme G1 bis G5 (2023–2026)</h3>
        <p className="muted">
          179 Stürme der Stufen G1 bis G5 (Kp ≥ 5−) seit 2023, außerhalb des Trainingszeitraums,
          nach Stufe getrennt: WINDMI-Modell-AL und Wahrscheinlichkeitsmodell im Vergleich zu
          beobachtetem AL (ACE-Echtzeitdaten, WDC Kyoto, GFZ Kp). WINDMI arbeitet bei G2 und G3
          am besten (Median-ARV 0,83 und 0,82), bei G1 schwächer (0,98) und bei G5 nicht (5,28);
          das Wahrscheinlichkeitsmodell hat bei G1 bis G4 einen Median-AUC von 0,72 bis 0,77.
          Jeder Sturm hat eine eigene Seite mit Zeitreihen und Kennzahlen.
        </p>
        <p style={{ marginBottom: 0 }}>
          <Link href="/sturm">Zur Gegenprobe der Stürme G1 bis G5 →</Link>
        </p>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <div className="section-head" style={{ marginBottom: 4 }}>
          <h3>Polarlicht-Oval gegen IMAGE FUV WIC (alle verfügbaren Tage)</h3>
          <span className="muted">
            {ovalAll.period.firstDay} – {ovalAll.period.lastDay}
          </span>
        </div>
        <p className="muted">
          Vergleich des Feldstein-Starkov-Ovals (WINDMI-Modell-AL, 7 h Vorgeschichte) mit den
          Auroralgrenzen des IMAGE-Satelliten (WIC, Version 2, Chisham 2022) in korrigierten
          geomagnetischen Koordinaten (CGM). Abweichung = Satellit minus Modell in Grad
          magnetischer Breite; positiv heißt: Satellit liegt weiter polwärts oder ist breiter.
        </p>
        <p className="muted">
          {ovalAll.counts.satelliteDays} Tage mit WIC-Grenzen, davon {ovalAll.period.daysEvaluated}{" "}
          ausgewertet · {fmt(ovalAll.counts.evaluatedRows, 0)} Zeitpunkte ·{" "}
          {fmt(ovalAll.counts.sectorPairs, 0)} MLT-Sektoren. Ausgeschlossen:{" "}
          {fmt(ovalAll.counts.excludedNoBoundary, 0)} Zeilen ohne gültige beidseitige Grenze.
        </p>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Größe</th>
                <th className="num">Satellit</th>
                <th className="num">Modell</th>
                <th className="num">Abweichung (Bias)</th>
                <th className="num">MAE</th>
                <th className="num">RMSE</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Äquatorwärtige Grenze (Hauptoval, m = 1)</td>
                <td className="num">{fmt(ov.meanSatellite.equatorwardLat, 1)}°</td>
                <td className="num">{fmt(ov.meanModel.equatorwardLat, 1)}°</td>
                <td className="num">{signed(ov.equatorward.bias)}°</td>
                <td className="num">{fmt(ov.equatorward.mae)}°</td>
                <td className="num">{fmt(ov.equatorward.rmse)}°</td>
              </tr>
              <tr>
                <td>Polwärtige Grenze</td>
                <td className="num">{fmt(ov.meanSatellite.polewardLat, 1)}°</td>
                <td className="num">{fmt(ov.meanModel.polewardLat, 1)}°</td>
                <td className="num">{signed(ov.poleward.bias)}°</td>
                <td className="num">{fmt(ov.poleward.mae)}°</td>
                <td className="num">{fmt(ov.poleward.rmse)}°</td>
              </tr>
              <tr>
                <td>Breite (Hauptoval)</td>
                <td className="num">{fmt(ov.meanSatellite.width, 1)}°</td>
                <td className="num">{fmt(ov.meanModel.width, 1)}°</td>
                <td className="num">{signed(ov.width.bias)}°</td>
                <td className="num">{fmt(ov.width.mae)}°</td>
                <td className="num">{fmt(ov.width.rmse)}°</td>
              </tr>
              <tr>
                <td>Äquatorwärtige Grenze gegen diffuses Polarlicht (Modell m = 2)</td>
                <td className="num">{fmt(ov.meanSatellite.equatorwardLat, 1)}°</td>
                <td className="num">{fmt(ov.meanModel.diffuseLat, 1)}°</td>
                <td className="num">{signed(ov.diffuseBoundary.bias)}°</td>
                <td className="num">{fmt(ov.diffuseBoundary.mae)}°</td>
                <td className="num">{fmt(ov.diffuseBoundary.rmse)}°</td>
              </tr>
              <tr>
                <td>Breite bis zur diffusen Grenze (Modell m = 2)</td>
                <td className="num">{fmt(ov.meanSatellite.width, 1)}°</td>
                <td className="num">{fmt(ov.meanModel.diffuseWidth, 1)}°</td>
                <td className="num">{signed(ov.widthVsDiffuse.bias)}°</td>
                <td className="num">{fmt(ov.widthVsDiffuse.mae)}°</td>
                <td className="num">{fmt(ov.widthVsDiffuse.rmse)}°</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="muted" style={{ marginTop: 8 }}>
          Die WIC-Grenze ist eine Luminiszenzgrenze und schließt diffuses Polarlicht ein. Gegen
          die Modellgrenze des diffusen Polarlichts sinkt die äquatorwärtige Abweichung von{" "}
          {signed(ov.equatorward.bias)}° auf {signed(ov.diffuseBoundary.bias)}° (MAE{" "}
          {fmt(ov.diffuseBoundary.mae)}°). Die polwärtige Grenze passt gut.
        </p>

        <div className="two-col" style={{ marginTop: 12 }}>
          <div>
            <h3>Nach Aktivität</h3>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Klasse</th>
                    <th className="num">Sektoren</th>
                    <th className="num">Δ äquatorwärts (MAE)</th>
                    <th className="num">Δ polwärts (MAE)</th>
                    <th className="num">Δ diffus (MAE)</th>
                  </tr>
                </thead>
                <tbody>
                  {ovalAll.byActivity.map((g) => (
                    <tr key={g.label}>
                      <td>{g.label}</td>
                      <td className="num">{fmt(g.nSectors, 0)}</td>
                      <td className="num">{signed(g.equatorward.bias)}° ({fmt(g.equatorward.mae)}°)</td>
                      <td className="num">{signed(g.poleward.bias)}° ({fmt(g.poleward.mae)}°)</td>
                      <td className="num">{signed(g.diffuseBoundary.bias)}° ({fmt(g.diffuseBoundary.mae)}°)</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted" style={{ marginTop: 6 }}>
              Aktiv: beobachtetes AL ≤ −100 nT. Ruhig: AL &gt; −100 nT. WINDMI unterschätzt
              starke negative AL-Spitzen; das Oval folgt dem Modell-AL, nicht dem beobachteten
              AL.
            </p>
          </div>
          <div>
            <h3>Nach MLT-Bereich</h3>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>MLT</th>
                    <th className="num">Sektoren</th>
                    <th className="num">Δ äquatorwärts (MAE)</th>
                    <th className="num">Δ polwärts (MAE)</th>
                    <th className="num">Δ diffus (MAE)</th>
                  </tr>
                </thead>
                <tbody>
                  {ovalAll.bySector.map((g) => (
                    <tr key={g.sector ?? g.label}>
                      <td>{g.label ?? g.sector}</td>
                      <td className="num">{fmt(g.nSectors, 0)}</td>
                      <td className="num">{signed(g.equatorward.bias)}° ({fmt(g.equatorward.mae)}°)</td>
                      <td className="num">{signed(g.poleward.bias)}° ({fmt(g.poleward.mae)}°)</td>
                      <td className="num">{signed(g.diffuseBoundary.bias)}° ({fmt(g.diffuseBoundary.mae)}°)</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        <p className="muted" style={{ marginTop: 8 }}>
          Koordinaten: Die WIC-Grenzen werden von AACGM nach CGM umgerechnet. Für die vielen
          Punkte nutzt der Lauf genäherte Tabellen; gegen die exakte Umrechnung der früheren
          7-Tage-Stichprobe ({fmt(ovalAll.meta.approximation.validation.points, 0)} Punkte)
          beträgt der größte Fehler {fmt(ovalAll.meta.approximation.validation.cgmLatDeg.maxAbs, 3)}°
          in der Breite und {fmt(ovalAll.meta.approximation.validation.cgmMltHours.maxAbs, 3)} h
          in der MLT. Die Korrektur AACGM → CGM ändert den äquatorwärtigen Bias um{" "}
          {fmt(ovalAll.coordinateComparison.change.equatorward.bias, 1)}°. Die frühere
          7-Tage-Stichprobe (3 167 Zeitpunkte, 29 904 Sektoren) zeigt dieselbe Richtung; der
          neue Lauf umfasst alle {ovalAll.period.daysEvaluated} Tage mit gültigen Grenzen. Die
          Südhalbkugel und Jahre nach Oktober 2002 sind nicht enthalten.
        </p>
        <p className="muted">
          Live-Stichprobe gegen NOAA OVATION (18.12.2026, ruhige Aktivität): Bei Schwelle 10 %
          liegt die OVATION-Grenze im Mittel 4,5° weiter äquatorwärts und 0,9° weiter
          äquatorwärts an der polwärtigen Grenze; bei 20 % stimmen die Nachtgrenzen auf etwa 1°
          überein. Das ist eine Momentaufnahme und hängt stark von der Schwelle ab.
        </p>
      </div>
    </section>
  );
}
