"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import LineChart, { type ChartMarker } from "@/components/LineChart";
import MaterialIcon from "@/components/MaterialIcon";
import {
  STORM_DEMOS,
  deriveStormDemo,
  type StormDemoConfig,
  type StormDemoFacts,
  type StormDemoSource,
} from "@/lib/storm-demo";

interface StormDemosProps {
  onOpenLive: () => void;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** "08.10. 07:20 UTC" */
function fmtDayTime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "–";
  const d = new Date(ms);
  return `${pad2(d.getUTCDate())}.${pad2(d.getUTCMonth() + 1)}. ${pad2(d.getUTCHours())}:${pad2(
    d.getUTCMinutes(),
  )} UTC`;
}

/** "07:20 UTC" */
function fmtClock(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "–";
  const d = new Date(ms);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())} UTC`;
}

function fmtWindow(startMs: number, endMs: number): string {
  const f = (ms: number) => {
    const d = new Date(ms);
    return `${pad2(d.getUTCDate())}.${pad2(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${pad2(
      d.getUTCHours(),
    )}:${pad2(d.getUTCMinutes())}`;
  };
  return `${f(startMs)} – ${f(endMs)} UTC`;
}

function fmtNum(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "–";
  return value.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtSigned(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "–";
  const sign = value < 0 ? "−" : value > 0 ? "+" : "";
  return `${sign}${fmtNum(Math.abs(value), digits)}`;
}

function fmtPct(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "–";
  return `${fmtNum(value * 100, digits)} %`;
}

function DemoCard({
  config,
  facts,
  source,
}: {
  config: StormDemoConfig;
  facts: StormDemoFacts;
  source: StormDemoSource;
}) {
  const focus = facts.focusOnset;
  const { al, prob, solarWind } = facts;
  const isG4 = facts.grade === "G4";
  const thresholdPct = +(prob.threshold * 100).toFixed(1);

  const onsetMarker: ChartMarker[] = focus
    ? [{ time: focus.timeMs, label: `Onset ${fmtClock(focus.timeMs)}`, color: "var(--text)" }]
    : [];

  const modelMin = al.minModel?.value ?? null;
  const obsMin = al.minObs?.value ?? null;
  const modelMinAbs = modelMin !== null ? Math.abs(modelMin) : null;
  const obsMinAbs = obsMin !== null ? Math.abs(obsMin) : null;
  const windmiSentence =
    modelMinAbs === null || obsMinAbs === null
      ? null
      : modelMinAbs > obsMinAbs
        ? "WINDMI überschätzt die Stärke des Sturms."
        : modelMinAbs < obsMinAbs
          ? "WINDMI unterschätzt die Stärke des Sturms."
          : "WINDMI trifft die Stärke des Sturms.";
  const liftPp = facts.lift !== null ? Math.round(facts.lift * 100) : null;

  return (
    <article
      id={`demo-${facts.slug}`}
      className="card demo-case"
      data-storm-demo={facts.grade}
    >
      <div className="demo-case-head">
        <div className="demo-case-title">
          <div className="demo-badges">
            <span className={`demo-grade demo-grade-${facts.grade.toLowerCase()}`}>
              {facts.grade} · Kp max {facts.kpMaxNotation}
            </span>
            <span className="chip">Archivdaten · {source.window.stepMinutes}-min</span>
          </div>
          <h3>
            {facts.grade}: {facts.title}
          </h3>
          <p className="demo-intro">{config.intro}</p>
        </div>
        <Link href={`/sturm/${facts.slug}`} className="btn-with-icon demo-link-btn">
          Ganze Sturm-Seite ansehen
          <MaterialIcon name="arrow_forward" />
        </Link>
      </div>

      <div className="demo-numbers">
        <div className="demo-number">
          <span className="demo-number-label">Kp max</span>
          <strong className="demo-number-value">{facts.kpMaxNotation}</strong>
          <span className="demo-number-sub">
            {facts.grade} · Dst min {fmtSigned(facts.dstMin, 0)} nT
          </span>
        </div>
        <div className="demo-number">
          <span className="demo-number-label">AL beobachtet min</span>
          <strong className="demo-number-value">
            {fmtSigned(obsMin, 0)} <small>nT</small>
          </strong>
          <span className="demo-number-sub">{fmtDayTime(al.minObs?.ms ?? null)}</span>
        </div>
        <div className="demo-number">
          <span className="demo-number-label">WINDMI-AL min</span>
          <strong className="demo-number-value">
            {fmtSigned(modelMin, 0)} <small>nT</small>
          </strong>
          <span className="demo-number-sub">{fmtDayTime(al.minModel?.ms ?? null)}</span>
        </div>
        <div className="demo-number">
          <span className="demo-number-label">Onsets mit Alarm</span>
          <strong className="demo-number-value">
            {prob.hits}/{prob.onsets}
          </strong>
          <span className="demo-number-sub">
            {fmtPct(prob.hitRate, 0)} · Basisrate {fmtPct(prob.baseRate, 0)}
          </span>
        </div>
      </div>

      <p className={`demo-lesson ${isG4 ? "warn" : "ok"}`}>
        <strong>Merksatz:</strong> {config.lesson}
      </p>

      <ol className="demo-parts">
        <li className="demo-part">
          <div className="demo-part-head">
            <span className="demo-step-num" aria-hidden="true">
              1
            </span>
            <div className="demo-part-body">
              <h4>Sonnenwind lesen</h4>
              <p>
                Der Sonnenwind bringt Energie in die Magnetosphäre. <strong>Bz</strong> ist die
                Nord-Süd-Komponente des Magnetfelds: negative Werte zeigen nach Süden und koppeln
                besonders gut. <strong>v</strong> ist die Geschwindigkeit des Sonnenwinds.
              </p>
              <p>
                In diesem Sturm: Bz am tiefsten <strong>{fmtNum(solarWind.bzMin?.value ?? null, 1)} nT</strong>
                {solarWind.bzMin ? ` (${fmtDayTime(solarWind.bzMin.ms)})` : ""} · Geschwindigkeit
                am höchsten{" "}
                <strong>{fmtNum(solarWind.vMax?.value ?? null, 0)} km/s</strong>
                {solarWind.vMax ? ` (${fmtDayTime(solarWind.vMax.ms)})` : ""}.
              </p>
              <p className="muted">
                In der Live-Ansicht findest du diese Werte in der Karte „Solarwind am L1-Punkt“
                und im Bz-Diagramm.
              </p>
            </div>
          </div>
          <div className="demo-chart">
            <LineChart
              times={source.series.times}
              timeMode="dm"
              xTicks={3}
              unit="Bz: nT (links) · v: km/s (rechts)"
              height={220}
              ariaLabel={`Sonnenwind Bz und Geschwindigkeit, ${facts.title}`}
              series={[
                { name: "Bz GSM (nT)", color: "var(--violet)", values: source.series.bz },
                {
                  name: "Geschwindigkeit (km/s)",
                  color: "var(--good)",
                  values: source.series.v,
                  axis: "right",
                },
              ]}
            />
            <p className="demo-caption">
              Bz (violett, linke Achse) und Geschwindigkeit (grün, rechte Achse) im ganzen
              Sturmfenster. Bz unter 0 heißt Süd.
            </p>
          </div>
        </li>

        <li className="demo-part">
          <div className="demo-part-head">
            <span className="demo-step-num" aria-hidden="true">
              2
            </span>
            <div className="demo-part-body">
              <h4>Onset-Wahrscheinlichkeit lesen</h4>
              <p>
                Die rote Kurve zeigt die Wahrscheinlichkeit für einen AL-Onset in den nächsten
                60 Minuten (Wahrscheinlichkeitsmodell 3.0.0). Über {fmtNum(thresholdPct, 0)} %
                gilt ein Alarm.
              </p>
              {focus ? (
                <p>
                  {focus.alertStartMs !== null
                    ? `Ab ${fmtDayTime(focus.alertStartMs)} lag die Kurve über der Schwelle (Alarm). `
                    : ""}
                  Der höchste Wert vor dem gezeigten Onset war{" "}
                  <strong>{fmtPct(focus.maxProb, 0)}</strong>
                  {focus.maxProbMs !== null ? ` um ${fmtClock(focus.maxProbMs)}` : ""}. Der
                  beobachtete AL-Onset folgte am <strong>{fmtDayTime(focus.timeMs)}</strong>
                  {focus.probAtOnset !== null
                    ? `; am Onset-Zeitpunkt lag die Wahrscheinlichkeit bei ${fmtPct(focus.probAtOnset, 0)}`
                    : ""}
                  .
                </p>
              ) : (
                <p className="muted">
                  Für dieses Beispiel wurde kein bestätigter Onset im Archiv gefunden.
                </p>
              )}
              <div className="demo-chips">
                <span className="chip">Basisrate {fmtPct(prob.baseRate, 0)}</span>
                <span className="chip">
                  Treffer {prob.hits}/{prob.onsets} ({fmtPct(prob.hitRate, 0)})
                </span>
                <span className="chip">Alarmdauer {fmtNum(prob.alertHours, 1)} h</span>
              </div>
            </div>
          </div>
          {facts.focusChart.times.length > 0 ? (
            <div className="demo-chart">
              <LineChart
                times={facts.focusChart.times}
                timeMode="dm"
                xTicks={3}
                unit="%"
                height={230}
                ariaLabel={`Onset-Wahrscheinlichkeit um den Onset am ${fmtDayTime(focus?.timeMs ?? null)}, ${facts.title}`}
                markers={onsetMarker}
                series={[
                  {
                    name: "Onset-Wahrscheinlichkeit (60 min)",
                    color: "var(--bad)",
                    values: facts.focusChart.probPct,
                  },
                  {
                    name: `Schwelle ${fmtNum(thresholdPct, 0)} % (Alarm)`,
                    color: "var(--muted)",
                    values: facts.focusChart.thresholdPct,
                    dashed: true,
                  },
                ]}
              />
              <p className="demo-caption">
                Fokus: 3 Stunden vor bis 2 Stunden nach dem gezeigten Onset. Gestrichelte Linie =
                Schwelle; die Markierung zeigt den bestätigten AL-Onset.
              </p>
            </div>
          ) : null}
        </li>

        <li className="demo-part">
          <div className="demo-part-head">
            <span className="demo-step-num" aria-hidden="true">
              3
            </span>
            <div className="demo-part-body">
              <h4>WINDMI-AL mit der Beobachtung vergleichen</h4>
              <p>
                WINDMI rechnet aus dem Sonnenwind ein Modell-AL. Vergleiche die Modellkurve mit
                dem beobachteten AL: Beobachtet <strong>{fmtSigned(obsMin, 0)} nT</strong>
                {al.minObs ? ` (${fmtDayTime(al.minObs.ms)})` : ""}, WINDMI{" "}
                <strong>{fmtSigned(modelMin, 0)} nT</strong>
                {al.minModel ? ` (${fmtDayTime(al.minModel.ms)})` : ""}.
                {windmiSentence ? ` ${windmiSentence}` : ""}
              </p>
              {al.arv !== null ? (
                <p className="muted">
                  ARV {fmtNum(al.arv, 2)} ({al.arv <= 1 ? "≤ 1" : "> 1"}:{" "}
                  {al.arv <= 1 ? "besser" : "schlechter"} als eine Vorhersage mit dem Mittelwert)
                  · r {fmtNum(al.cor, 2)} (0 bis 1: wie gut die Kurven im Takt laufen).
                </p>
              ) : null}
            </div>
          </div>
          <div className="demo-chart">
            <LineChart
              times={source.series.times}
              timeMode="dm"
              xTicks={3}
              unit="nT"
              height={250}
              ariaLabel={`Beobachtetes AL und WINDMI-Modell-AL, ${facts.title}`}
              markers={onsetMarker}
              series={[
                {
                  name: "AL beobachtet (Kyoto, 5-min-Mittel)",
                  color: "var(--warn)",
                  values: source.series.alObs,
                },
                {
                  name: "WINDMI Modell-AL",
                  color: "var(--accent)",
                  values: source.series.alModel,
                },
              ]}
            />
            <p className="demo-caption">
              Ganzer Sturmzeitraum: gelb = beobachtetes AL, blau = WINDMI-Modell. Nach unten heißt
              stärkerer Sturm. Die Markierung zeigt den Onset aus Schritt 2.
            </p>
          </div>
        </li>

        <li className="demo-part">
          <div className="demo-part-head">
            <span className="demo-step-num" aria-hidden="true">
              4
            </span>
            <div className="demo-part-body">
              <h4>Onset-Bilanz lesen</h4>
              <p>
                Von <strong>{prob.onsets}</strong> auswertbaren AL-Onsets im Sturmfenster hatten{" "}
                <strong>{prob.hits}</strong> einen Alarm in den 60 Minuten davor (
                {fmtPct(prob.hitRate, 0)}). Die Basisrate lag bei {fmtPct(prob.baseRate, 0)}: So
                oft folgt in diesem Sturm ohnehin ein Onset innerhalb von 60 Minuten.
                {liftPp !== null
                  ? liftPp > 0
                    ? ` Der Vorsprung der Trefferquote beträgt ${liftPp} Prozentpunkte.`
                    : " Die Trefferquote liegt nicht über der Basisrate."
                  : ""}
              </p>
              <p className="muted">
                Alarmphasen: {fmtNum(prob.alertEpisodes, 0)} · Alarmdauer:{" "}
                {fmtNum(prob.alertHours, 1)} h · Fehlalarm-Episoden:{" "}
                {fmtNum(prob.falseAlertEpisodesPerDay, 2)} pro Tag. Eine hohe Trefferquote allein
                sagt wenig: Vergleiche sie immer mit der Basisrate und der Alarmdauer. AUC{" "}
                {fmtNum(prob.auc, 3)} (Trennung aktiv/ruhig) und Brier {fmtNum(prob.brier, 3)}{" "}
                (kleiner ist besser) beschreiben die Güte der Wahrscheinlichkeit.
              </p>
            </div>
          </div>
        </li>
      </ol>

      <details className="demo-details">
        <summary>
          Daten und Methode zu diesem Beispiel
          <MaterialIcon name="expand_more" className="disclosure-icon" />
        </summary>
        <div className="demo-details-body">
          <p>
            <strong>Fenster:</strong> {fmtWindow(facts.windowStartMs, facts.windowEndMs)} ·{" "}
            {source.window.stepMinutes}-Minuten-Raster.
          </p>
          <ul className="tight">
            <li>
              <strong>Datenbasis:</strong> {facts.observedOnsets} beobachtete AL-Onsets; davon{" "}
              {prob.onsets} für die 60-Minuten-Wahrscheinlichkeit auswertbar (Fenster vollständig
              im Sturmfenster). {fmtNum(al.n, 0)} AL-Vergleichspunkte nach 12 h Einschwingzeit,{" "}
              {fmtNum(prob.n, 0)} Wahrscheinlichkeits-Schritte.
            </li>
            <li>
              <strong>Sonnenwind:</strong> {facts.sourceNotes.solarWind}.
            </li>
            <li>
              <strong>AL und Dst:</strong> {facts.sourceNotes.al}; {facts.sourceNotes.dst}.
            </li>
            <li>
              <strong>Kp:</strong> {facts.sourceNotes.kp}.
            </li>
            <li>
              <strong>Hinweis:</strong> {facts.sourceNotes.note}
            </li>
            <li>
              <strong>Modelle:</strong> WINDMI und Wahrscheinlichkeitsmodell 3.0.0 unverändert;
              Werte aus der Sturm-Gegenprobe, keine neue Anpassung. Gezeigter Onset: der
              bestätigte Onset mit der höchsten Wahrscheinlichkeit in den 60 Minuten davor (bei
              Gleichstand der früheste).
            </li>
          </ul>
        </div>
      </details>
    </article>
  );
}

export default function StormDemos({ onOpenLive }: StormDemosProps) {
  const [sources, setSources] = useState<Record<string, StormDemoSource> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
    setError(null);
    Promise.all(
      STORM_DEMOS.map(async (demo) => {
        const url = new URL(
          `${basePath}/data/storms/${demo.slug}.json`,
          window.location.origin,
        ).href;
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) {
          throw new Error(
            `Sturmdatei ${demo.slug} nicht erreichbar (HTTP ${response.status}).`,
          );
        }
        return [demo.slug, (await response.json()) as StormDemoSource] as const;
      }),
    ).then(
      (entries) => {
        if (cancelled) return;
        setSources(Object.fromEntries(entries) as Record<string, StormDemoSource>);
      },
      (reason: unknown) => {
        if (cancelled) return;
        setSources(null);
        setError(
          reason instanceof Error
            ? reason.message
            : "Beispieldaten konnten nicht geladen werden.",
        );
      },
    );
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  return (
    <div className="storm-demos">
      <div className="section-head demo-head">
        <div>
          <p className="card-label demo-kicker">Beispiele · Demo</p>
          <h2>Zwei echte Stürme aus dem Archiv: G3 und G4</h2>
          <p className="muted demo-lead">
            Hier liest du zwei vergangene Stürme mit denselben Größen wie in der Live-Ansicht.
            Die Daten stammen aus dem Sturmarchiv (ACE, Kyoto, GFZ) und sind keine Live-Werte.
            Folge den vier Schritten – so findest du die Werte auch in der App.
          </p>
        </div>
        <button type="button" className="demo-action-btn" onClick={onOpenLive}>
          Zur Live-Vorhersage
        </button>
      </div>

      <nav className="demo-jump" aria-label="Beispiele">
        {STORM_DEMOS.map((demo) => (
          <a key={demo.slug} href={`#demo-${demo.slug}`} className="demo-jump-link">
            {demo.label}
          </a>
        ))}
      </nav>

      {!sources && !error ? (
        <div className="alert">Beispieldaten werden aus dem Sturmarchiv geladen …</div>
      ) : null}

      {error ? (
        <div className="alert error">
          {error} Die Beispiele brauchen die Archivdateien unter <code>data/storms/</code>.
          <div>
            <button
              type="button"
              className="btn-with-icon demo-retry-btn"
              onClick={() => setAttempt((value) => value + 1)}
            >
              <MaterialIcon name="refresh" />
              Erneut laden
            </button>
          </div>
        </div>
      ) : null}

      {sources
        ? STORM_DEMOS.map((config) => {
            const source = sources[config.slug];
            if (!source) return null;
            return (
              <DemoCard
                key={config.slug}
                config={config}
                facts={deriveStormDemo(config, source)}
                source={source}
              />
            );
          })
        : null}

      <section className="card demo-howto" aria-labelledby="demo-howto-title">
        <h3 id="demo-howto-title">So nutzt du die Demo für die Live-Ansicht</h3>
        <div className="demo-map-grid">
          <div className="demo-map">
            <span className="demo-map-step">1 · Sonnenwind</span>
            <p>
              Die Karten „Solarwind am L1-Punkt“ und „Solarwind Bz und WINDMI-Modell-AL“ zeigen
              Bz, Geschwindigkeit, Dichte und Modell-AL. Stark negatives Bz und hohe
              Geschwindigkeit bedeuten gute Kopplung.
            </p>
          </div>
          <div className="demo-map">
            <span className="demo-map-step">2 · Wahrscheinlichkeit</span>
            <p>
              Die große Prozentzahl im „Substurm-Ausblick“ ist die 60-Minuten-Wahrscheinlichkeit
              wie im Demo-Diagramm; die Schwelle ist wählbar (Standard 50 %). Die
              „Substurm-Onset-Prognose“ (Phase 4) zeigt zusätzlich 15, 30 und 60 Minuten aus einem
              neueren Modell mit vorläufiger 5-%-Schwelle – nicht mit den Archivwerten hier
              verwechseln.
            </p>
          </div>
          <div className="demo-map">
            <span className="demo-map-step">3 · WINDMI und AL</span>
            <p>
              Die Karte „Deterministisch · WINDMI“ und das AL-Diagramm zeigen das Modell.
              Beobachtetes AL und bestätigte Onsets findest du im Verlauf der Onset-Kachel und im
              Tab „Prüfung“.
            </p>
          </div>
          <div className="demo-map">
            <span className="demo-map-step">4 · Grenzen beachten</span>
            <p>
              Modelle liefern Wahrscheinlichkeiten, keine Garantie. Bei G4 hielt der Alarm lange
              an, und WINDMI überschätzte die Stärke. Polarlichtsicht hängt zusätzlich von Ort,
              Dunkelheit und Wetter ab (Karte „Lokale Sichtbarkeit“).
            </p>
          </div>
        </div>
        <p className="muted demo-howto-note">
          Die Demo zeigt das Wahrscheinlichkeitsmodell 3.0.0 aus dem Sturmarchiv. Die
          Onset-Kachel in der Live-Ansicht nutzt ein anderes, eingefrorenes Modell (LightGBM +
          XGBoost) und ein 15-Minuten-Archiv; beides ist getrennt beschrieben.
        </p>
        <div className="demo-actions">
          <button type="button" className="demo-action-btn" onClick={onOpenLive}>
            Zur Live-Vorhersage
          </button>
          <Link href="/sturm" className="btn-with-icon demo-link-btn">
            Alle Stürme G1–G5 ansehen
            <MaterialIcon name="arrow_forward" />
          </Link>
        </div>
      </section>

      <details className="card demo-glossary">
        <summary>
          Kennzahlen einfach erklärt
          <MaterialIcon name="expand_more" className="disclosure-icon" />
        </summary>
        <dl className="demo-glossary-list">
          <dt>Basisrate</dt>
          <dd>
            Anteil der 5-Minuten-Schritte, in denen innerhalb der nächsten 60 Minuten ohnehin ein
            AL-Onset folgt. Hohe Basisrate heißt: viele Onsets, auch ohne Alarm.
          </dd>
          <dt>Trefferquote</dt>
          <dd>
            Anteil der auswertbaren beobachteten Onsets, vor denen es in den 60 Minuten davor
            mindestens einen Alarm gab. Immer mit der Basisrate vergleichen.
          </dd>
          <dt>ARV</dt>
          <dd>
            Fehlervarianz geteilt durch die Varianz des beobachteten AL. Bis 1 ist das Modell
            nicht schlechter als eine Vorhersage mit dem Mittelwert; über 1 ist es schlechter.
          </dd>
          <dt>r</dt>
          <dd>
            Korrelation zwischen WINDMI-Modell-AL und beobachtetem AL (0 bis 1). Höher heißt: Die
            Kurven laufen ähnlicher im Takt.
          </dd>
          <dt>AUC</dt>
          <dd>
            Wie gut die Wahrscheinlichkeit aktive von ruhigen Phasen trennt (0,5 = Zufall,
            1 = perfekt).
          </dd>
          <dt>Brier</dt>
          <dd>Mittlerer quadratischer Fehler der Wahrscheinlichkeit. Kleiner ist besser.</dd>
          <dt>Alarmdauer</dt>
          <dd>
            Gesamtzeit im Sturmfenster, in der die Wahrscheinlichkeit über der Schwelle lag.
          </dd>
          <dt>Fehlalarm-Episoden pro Tag</dt>
          <dd>
            Alarmphasen ohne Onset in den nächsten 60 Minuten, geteilt durch die Fensterlänge in
            Tagen.
          </dd>
        </dl>
      </details>
    </div>
  );
}
