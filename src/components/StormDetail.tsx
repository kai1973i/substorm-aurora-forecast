"use client";

import Link from "next/link";
import LineChart from "@/components/LineChart";
import MaterialIcon from "@/components/MaterialIcon";

export interface StormAlMetrics {
  n: number;
  meanObs?: number | null;
  meanModel?: number | null;
  minObs: number | null;
  minModel: number | null;
  arv: number | null;
  cor: number | null;
  rmse: number | null;
}

export interface StormProbMetrics {
  n: number;
  baseRate: number | null;
  auc: number | null;
  brier: number | null;
  threshold: number;
  onsets: number;
  hits: number;
  hitRate: number | null;
  leadMedianMin: number | null;
  alertSamples: number;
  alertEpisodes: number;
  falseAlertEpisodes: number;
  falseAlertEpisodesPerDay: number | null;
  alertHours: number | null;
}

export interface StormOnsetEvent {
  time: number;
  detected: boolean;
  alertLeadMin: number | null;
  maxProbBefore: number | null;
}

export interface StormDetailData {
  slug: string;
  title: string;
  dateLabel: string;
  level: "G1" | "G2" | "G3" | "G4" | "G5";
  kpMax: number;
  kpMaxNotation: string;
  dstMin: number | null;
  window: { start: string; end: string; stepMinutes: number };
  data: { solarWind: string; al: string; dst: string; kp: string; note: string };
  summary: {
    al: StormAlMetrics;
    prob: StormProbMetrics | null;
    kpMax: number;
    kpMaxNotation: string;
    dstMin: number | null;
    onsets: number;
  };
  onsetEvents: StormOnsetEvent[];
  series: {
    times: number[];
    by: (number | null)[];
    bz: (number | null)[];
    v: (number | null)[];
    n: (number | null)[];
    alObs: (number | null)[];
    alModel: (number | null)[];
    prob: (number | null)[];
  };
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function fmtUtc(ms: number, withDate = false): string {
  const d = new Date(ms);
  const hm = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
  if (!withDate) return hm;
  return `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}. ${hm}`;
}

function fmtUtcRange(startIso: string, endIso: string): string {
  const a = new Date(startIso);
  const b = new Date(endIso);
  const f = (d: Date) =>
    `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  return `${f(a)} – ${f(b)} UTC`;
}

function fmtNum(x: number | null | undefined, digits = 1): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return "–";
  return x.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtSigned(x: number | null | undefined, digits = 1): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return "–";
  const s = fmtNum(Math.abs(x), digits);
  return `${x >= 0 ? "+" : "−"}${s}`;
}

function fmtPct(x: number | null | undefined, digits = 1): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return "–";
  return `${fmtNum(x * 100, digits)} %`;
}

export default function StormDetail({ data }: { data: StormDetailData }) {
  const s = data.series;
  const al = data.summary.al;
  const prob = data.summary.prob;

  const minObsIdx = s.alObs.reduce<number>(
    (best, v, i) => (v !== null && (best < 0 || v < (s.alObs[best] as number)) ? i : best),
    -1,
  );
  const minObsTime = minObsIdx >= 0 ? s.times[minObsIdx] : null;
  const minModelIdx = s.alModel.reduce<number>(
    (best, v, i) => (v !== null && (best < 0 || v < (s.alModel[best] as number)) ? i : best),
    -1,
  );
  const minModelTime = minModelIdx >= 0 ? s.times[minModelIdx] : null;

  const probPct = s.prob.map((p) => (p === null ? null : +(p * 100).toFixed(1)));
  const thresholdLine = s.prob.map((p) => (p === null ? null : 50));

  const alertColor = "var(--bad)";
  const missed = data.onsetEvents.filter((e) => !e.detected).length;

  return (
    <main className="page">
      <header className="topbar">
        <div>
          <p className="muted back-links">
            <Link href="/" className="back-link">
              <MaterialIcon name="arrow_back" className="material-icon-sm" />
              Zur App
            </Link>
            <span aria-hidden="true">·</span>
            <Link href="/sturm" className="back-link">
              Alle Stürme
            </Link>
          </p>
          <h1>{data.title}</h1>
          <p className="subtitle">
            {data.dateLabel} · Gegenprobe außerhalb des Trainingszeitraums (Modell 3.0.0, Training
            2001–2019) · alle Zeiten in UTC
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <span className="pill">
            {data.level} · Kp max {data.kpMaxNotation}
          </span>
          <span className="badge">Kein operationeller Warndienst</span>
        </div>
      </header>

      <div className="grid grid-3" style={{ marginTop: 12 }}>
        <div className="card">
          <div className="card-label">Sturm</div>
          <dl className="kv">
            <dt>NOAA-Stufe</dt>
            <dd>
              {data.level} (Kp max {data.kpMaxNotation})
            </dd>
            <dt>Minimales Dst (Kyoto)</dt>
            <dd>{fmtNum(data.summary.dstMin, 0)} nT</dd>
            <dt>Beobachtetes AL, Minimum</dt>
            <dd>
              {fmtNum(al.minObs, 0)} nT
              {minObsTime !== null ? ` (${fmtUtc(minObsTime)})` : ""}
            </dd>
            <dt>Fenster</dt>
            <dd style={{ fontSize: "0.85rem" }}>
              {fmtUtcRange(data.window.start, data.window.end)}
            </dd>
          </dl>
        </div>

        <div className="card">
          <div className="card-label">WINDMI gegen beobachtetes AL</div>
          <dl className="kv">
            <dt>Modell-AL, Minimum</dt>
            <dd>
              {fmtNum(al.minModel, 0)} nT
              {minModelTime !== null ? ` (${fmtUtc(minModelTime)})` : ""}
            </dd>
            <dt>ARV (Fehlervarianz / AL-Varianz)</dt>
            <dd>{fmtNum(al.arv, 2)}</dd>
            <dt>Korrelation</dt>
            <dd>{fmtNum(al.cor, 2)}</dd>
            <dt>RMSE</dt>
            <dd>{fmtNum(al.rmse, 0)} nT</dd>
            <dt>Bewertete 5-min-Punkte</dt>
            <dd>{fmtNum(al.n, 0)} (nach 12 h Einschwingzeit)</dd>
          </dl>
        </div>

        <div className="card">
          <div className="card-label">Wahrscheinlichkeitsmodell (Schwelle 0,5)</div>
          {prob ? (
            <dl className="kv">
              <dt>ROC-AUC</dt>
              <dd>{fmtNum(prob.auc, 3)}</dd>
              <dt>Brier-Score</dt>
              <dd>{fmtNum(prob.brier, 4)}</dd>
              <dt>Basisrate (Onset in 60 min)</dt>
              <dd>{fmtPct(prob.baseRate)}</dd>
              <dt>Erkannte Onsets</dt>
              <dd>
                {fmtPct(prob.hitRate)} ({prob.hits}/{prob.onsets})
              </dd>
              <dt>Alarmstunden / Fehlalarm-Episoden pro Tag</dt>
              <dd>
                {fmtNum(prob.alertHours, 1)} h / {fmtNum(prob.falseAlertEpisodesPerDay, 2)}
              </dd>
              <dt>Median Vorlaufzeit</dt>
              <dd>{prob.leadMedianMin !== null ? `${fmtNum(prob.leadMedianMin, 0)} min` : "–"}</dd>
            </dl>
          ) : (
            <p className="muted">Zu wenige gültige Daten für Kennzahlen.</p>
          )}
        </div>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h3>Beobachtetes AL und WINDMI-Modell-AL</h3>
        <LineChart
          times={s.times}
          timeMode="dm"
          unit="nT"
          height={300}
          ariaLabel={`Beobachtetes AL und WINDMI-Modell-AL, ${data.title}`}
          series={[
            { name: "AL beobachtet (Kyoto, 5-min-Mittel)", color: "var(--warn)", values: s.alObs },
            { name: "WINDMI Modell-AL", color: "var(--accent)", values: s.alModel },
          ]}
        />
        <p className="muted" style={{ marginTop: 8 }}>
          WINDMI mit nominellen Parametern (Mays et al. 2009), gleichgerichteter v·Bs-Kopplung und
          λ_AL = 3275 A/nT, gestartet aus dem Ruhezustand am Fensterbeginn (24 h vor dem Sturm).
          Die ersten 12 h gelten als Einschwingzeit und gehen nicht in ARV, Korrelation und RMSE
          ein. Beobachtetes AL: WDC Kyoto, 1-min-Werte (vorläufig), 5-min-Mittel.
        </p>
      </div>

      <div className="two-col" style={{ marginTop: 14 }}>
        <div className="card">
          <h3>Sonnenwind: Bz (GSM)</h3>
          <LineChart
            times={s.times}
            timeMode="dm"
            unit="nT"
            height={230}
            ariaLabel={`Bz GSM während ${data.title}`}
            series={[{ name: "Bz GSM (nT)", color: "var(--violet)", values: s.bz }]}
          />
        </div>
        <div className="card">
          <h3>Sonnenwind: Geschwindigkeit</h3>
          <LineChart
            times={s.times}
            timeMode="dm"
            unit="km/s"
            height={230}
            ariaLabel={`Sonnenwindgeschwindigkeit während ${data.title}`}
            series={[{ name: "v (km/s)", color: "var(--good)", values: s.v }]}
          />
        </div>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h3>Wahrscheinlichkeit für einen Onset in den nächsten 60 Minuten</h3>
        <LineChart
          times={s.times}
          timeMode="dm"
          unit="%"
          height={260}
          ariaLabel={`Onset-Wahrscheinlichkeit und Schwelle 0,5, ${data.title}`}
          series={[
            { name: "Wahrscheinlichkeit (%)", color: alertColor, values: probPct },
            { name: "Schwelle 0,5 (50 %)", color: "var(--muted)", values: thresholdLine, dashed: true },
          ]}
        />
        <p className="muted" style={{ marginTop: 8 }}>
          Modell 3.0.0 unverändert; 10 Solarwind-Merkmale aus den jeweils letzten 4 h
          (5-min-Raster). Ein Alarm liegt vor, wenn die Wahrscheinlichkeit ≥ 0,5 ist. Zielgröße ist
          ein AL-Onset innerhalb der nächsten 60 min (Newell &amp; Gjerloev 2011).
        </p>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h3>Onsets im Sturmfenster</h3>
        <p className="muted">
          {data.onsetEvents.length} beobachtete AL-Onsets, davon {data.onsetEvents.length - missed}{" "}
          mit mindestens einem Alarm in den 60 min davor und {missed} ohne Alarm. Ein hoher Anteil
          an Alarmen ist während eines Sturms nicht automatisch ein guter Treffer: Die Basisrate
          zeigt, wie oft ohnehin ein Onset innerhalb von 60 min folgt.
        </p>
        <details>
          <summary>
            Alle {data.onsetEvents.length} Onsets anzeigen
            <MaterialIcon name="expand_more" className="disclosure-icon" />
          </summary>
          <div className="table-scroll" style={{ marginTop: 8 }}>
            <table>
              <thead>
                <tr>
                  <th>Onset (UTC)</th>
                  <th>Erkannt</th>
                  <th className="num">Vorlaufzeit</th>
                  <th className="num">Größte Wahrscheinlichkeit davor</th>
                </tr>
              </thead>
              <tbody>
                {data.onsetEvents.map((e) => (
                  <tr key={e.time}>
                    <td>{fmtUtc(e.time, true)}</td>
                    <td>{e.detected ? "ja" : "nein"}</td>
                    <td className="num">
                      {e.alertLeadMin !== null ? `${fmtNum(e.alertLeadMin, 0)} min` : "–"}
                    </td>
                    <td className="num">
                      {e.maxProbBefore !== null ? fmtPct(e.maxProbBefore, 0) : "–"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h3>Daten und Einordnung</h3>
        <ul className="tight">
          <li>
            <strong>Sonnenwind:</strong> {data.data.solarWind}.
          </li>
          <li>
            <strong>AL und Dst:</strong> {data.data.al}; {data.data.dst}.
          </li>
          <li>
            <strong>Kp:</strong> {data.data.kp}.
          </li>
          <li>
            <strong>Vorläufig und genähert:</strong> {data.data.note}
          </li>
          <li>
            <strong>Keine Trainingsanpassung:</strong> Weder WINDMI noch das Wahrscheinlichkeitsmodell
            wurden für diese Stürme verändert. Die Stürme liegen außerhalb des Trainingszeitraums
            2001–2019; die Stürme 2023–2024 fallen in den Testzeitraum 2022–2024, die von
            2025–2026 liegen danach. G4 und G5 sind deutlich stärker als die meisten Trainingsfälle.
          </li>
          <li>
            <strong>Einordnung der Stufe:</strong> Die Stufe folgt dem höchsten Kp im Sturm (GFZ).
            Bei G1 und G2 ist die AL-Schwankung im Fenster klein; ARV und Korrelation reagieren
            dadurch empfindlicher auf einzelne Stunden als bei G3 bis G5.
          </li>
        </ul>
      </div>
    </main>
  );
}
