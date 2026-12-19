import Link from "next/link";
import { readStormsIndex, type StormSummary } from "@/lib/storm-index";

export const metadata = {
  title: "Gegenprobe: geomagnetische Stürme ab G4 · Substurm-Vorhersage",
  description:
    "Rückblick auf die großen geomagnetischen Stürme ab Stufe G4 seit 2023: WINDMI-Modell-AL und Wahrscheinlichkeitsmodell gegen beobachtetes AL.",
};

function fmtNum(x: number | null, digits = 1): string {
  if (x === null || !Number.isFinite(x)) return "–";
  return x.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtSigned(x: number | null, digits = 0): string {
  if (x === null || !Number.isFinite(x)) return "–";
  const s = fmtNum(Math.abs(x), digits);
  return `${x >= 0 ? "+" : "−"}${s}`;
}

function fmtPct(x: number | null, digits = 0): string {
  if (x === null || !Number.isFinite(x)) return "–";
  return `${fmtNum(x * 100, digits)} %`;
}

function median(values: (number | null)[]): number | null {
  const a = values.filter((v): v is number => v !== null && Number.isFinite(v)).sort((x, y) => x - y);
  if (a.length === 0) return null;
  const mid = Math.floor(a.length / 2);
  return a.length % 2 === 0 ? (a[mid - 1] + a[mid]) / 2 : a[mid];
}

function minOf(values: (number | null)[]): number | null {
  const a = values.filter((v): v is number => v !== null && Number.isFinite(v));
  return a.length ? Math.min(...a) : null;
}

function maxOf(values: (number | null)[]): number | null {
  const a = values.filter((v): v is number => v !== null && Number.isFinite(v));
  return a.length ? Math.max(...a) : null;
}

function fmtUtc(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} UTC`;
}

export default function StormsPage() {
  const index = readStormsIndex();
  const storms: StormSummary[] = index.storms;
  const arvMedian = median(storms.map((s) => s.arv));
  const corMedian = median(storms.map((s) => s.cor));
  const arvAboveOne = storms.filter((s) => s.arv !== null && s.arv > 1).length;
  const aucMin = minOf(storms.map((s) => s.auc));
  const aucMax = maxOf(storms.map((s) => s.auc));
  const hitMin = minOf(storms.map((s) => s.hitRate));
  const hitMax = maxOf(storms.map((s) => s.hitRate));
  const baseMin = minOf(storms.map((s) => s.baseRate));
  const baseMax = maxOf(storms.map((s) => s.baseRate));
  const alertMax = maxOf(storms.map((s) => s.alertHours));
  const g5 = storms.filter((s) => s.level === "G5").length;
  const overestimates = storms.filter(
    (s) => s.alMinObs !== null && s.alMinModel !== null && s.alMinModel < s.alMinObs,
  ).length;

  return (
    <main className="page">
      <header className="topbar">
        <div>
          <p className="muted" style={{ margin: "0 0 4px", fontSize: "0.85rem" }}>
            <Link href="/">← Zur App</Link>
          </p>
          <h1>Gegenprobe: große geomagnetische Stürme ab G4</h1>
          <p className="subtitle">
            Die letzten schweren Stürme (2023 bis 2026, Stufe G4 oder G5) im Rückblick: WINDMI-
            und Wahrscheinlichkeitsmodell gegen beobachtetes AL. Die Modelle wurden dafür nicht
            verändert.
          </p>
        </div>
        <span className="badge">Kein operationeller Warndienst</span>
      </header>

      <div className="card" style={{ marginTop: 12 }}>
        <h3>Was diese Gegenprobe zeigt</h3>
        <p className="muted">
          Das Wahrscheinlichkeitsmodell (Version 2.0.0) wurde auf 2001–2013 trainiert und auf
          2016–2018 getestet. Die hier gezeigten Stürme sind deutlich stärker als die meisten
          Fälle aus diesen Jahren. Die Gegenprobe prüft, ob die Modelle auch bei extremen
          Bedingungen brauchbare Werte liefern. Auswahl: {storms.length} Stürme seit 2023 mit
          Kp ≥ 8− (GFZ Kp), also Stufe G4 oder G5 ({g5} davon G5). Streng „größer als G4“ ist nur
          der Sturm im Mai 2024; er ist enthalten.
        </p>
        <ul className="tight">
          <li>
            <strong>WINDMI:</strong> Median ARV {fmtNum(arvMedian, 2)}, Median Korrelation{" "}
            {fmtNum(corMedian, 2)}. Bei {arvAboveOne} von {storms.length} Stürmen liegt der ARV über
            1 (Modellfehler größer als die beobachtete AL-Schwankung). Bei {overestimates} von{" "}
            {storms.length} Stürmen reicht die Modellspitze tiefer als die beobachtete AL-Spitze,
            bei den übrigen bleibt sie darüber. Die Amplitude ist bei G4/G5 also unzuverlässig.
          </li>
          <li>
            <strong>Wahrscheinlichkeitsmodell (Schwelle 0,5):</strong> ROC-AUC {fmtNum(aucMin, 2)}{" "}
            bis {fmtNum(aucMax, 2)}; erkannte Onsets {fmtPct(hitMin)} bis {fmtPct(hitMax)}. In
            Stürmen ist die Basisrate hoch ({fmtPct(baseMin, 0)} bis {fmtPct(baseMax, 0)} der
            5-Minuten-Schritte haben einen Onset in den nächsten 60 min), und bei Daueranschlag
            (bis {fmtNum(alertMax, 1)} h mit Wahrscheinlichkeit ≥ 0,5 in einem Sturm) sind hohe
            Trefferquoten kein Prognosegewinn. Aussagekräftiger sind AUC, Brier-Score und die
            Alarmstunden.
          </li>
          <li>
            <strong>Grenzen:</strong> Als Sonnenwind-Eingabe dienen ACE-1-min-Echtzeitdaten am
            L1-Punkt (NOAA-SWPC-Archiv über NASA Solarsoft), auf Erde verschoben mit
            (1,5·10⁹ m − 10 R_E)/v und zu 5-min-Mitteln gemittelt. Das ersetzt keine OMNI-Daten:
            Die Zeitverschiebung ist genähert, die Daten sind vorläufig. AL und Dst stammen vom
            WDC Kyoto (vorläufig), Kp von GFZ Potsdam (CC BY 4.0).
          </li>
        </ul>
        <p className="muted">
          Methode im Detail: {index.method.windmi} {index.method.probabilistic} Fenster: 24 h vor dem
          ersten bis 21 h nach dem letzten hohen Kp-Slot; WINDMI-Kennzahlen nach 12 h
          Einschwingzeit. Einzelheiten in <code>VALIDATION.md</code>.
        </p>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <div className="section-head" style={{ marginBottom: 4 }}>
          <h3>Übersicht der Stürme</h3>
          <span className="muted">
            {storms.length} Stürme · Stand {fmtUtc(index.generatedAt)}
          </span>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Sturm (UTC)</th>
                <th>Stufe</th>
                <th className="num">Kp max</th>
                <th className="num">Dst min</th>
                <th className="num">AL min beob.</th>
                <th className="num">AL min Modell</th>
                <th className="num">ARV</th>
                <th className="num">r</th>
                <th className="num">AUC</th>
                <th className="num">Onsets erkannt</th>
                <th className="num">Basisrate</th>
                <th className="num">Alarm-h</th>
                <th className="num">Fehlalarm/Tag</th>
              </tr>
            </thead>
            <tbody>
              {storms.map((s) => (
                <tr key={s.slug}>
                  <td>
                    <Link href={`/sturm/${s.slug}`}>{s.dateLabel}</Link>
                  </td>
                  <td>{s.level}</td>
                  <td className="num">{s.kpMaxNotation}</td>
                  <td className="num">{fmtSigned(s.dstMin, 0)}</td>
                  <td className="num">{fmtSigned(s.alMinObs, 0)}</td>
                  <td className="num">{fmtSigned(s.alMinModel, 0)}</td>
                  <td className="num">{fmtNum(s.arv, 2)}</td>
                  <td className="num">{fmtNum(s.cor, 2)}</td>
                  <td className="num">{fmtNum(s.auc, 3)}</td>
                  <td className="num">
                    {fmtPct(s.hitRate, 0)} ({s.hits}/{s.onsets})
                  </td>
                  <td className="num">{fmtPct(s.baseRate, 0)}</td>
                  <td className="num">{fmtNum(s.alertHours, 1)}</td>
                  <td className="num">{fmtNum(s.falseAlertEpisodesPerDay, 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted" style={{ marginTop: 8 }}>
          AL-Werte in nT. Dst aus Kyoto-Stundenwerten (vorläufig). „Onsets erkannt“ bezieht sich
          auf Alarme mit Wahrscheinlichkeit ≥ 0,5 in den 60 min vor einem AL-Onset; ein Onset wird
          nur gezählt, wenn das 60-Minuten-Fenster im Sturmfenster liegt.
        </p>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <h3>Daten und Reproduktion</h3>
        <ul className="tight">
          <li>
            Erzeugt von <code>scripts/build-storm-replay.mts</code> (npm-Script{" "}
            <code>storms:build</code>): lädt GFZ-Kp, ACE-Tagesdateien und Kyoto-AL/Dst, rechnet
            WINDMI und das Wahrscheinlichkeitsmodell und schreibt{" "}
            <code>public/data/storms/index.json</code> sowie eine JSON-Datei je Sturm.
          </li>
          <li>
            Öffentliche Quellen: GFZ Potsdam Kp (CC BY 4.0), NOAA SWPC Archiv der ACE-Echtzeitdaten
            über NASA Solarsoft, WDC for Geomagnetism Kyoto (AL, Dst). Vorläufige Daten; keine
            amtliche Warnung.
          </li>
        </ul>
      </div>

      <footer>
        <p>
          Substurm-Vorhersage · Gegenprobe G4/G5-Stürme · Zeiten in UTC · Kein operationeller
          Warndienst.
        </p>
      </footer>
    </main>
  );
}
