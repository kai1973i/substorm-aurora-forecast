import Link from "next/link";
import AppVersion from "@/components/AppVersion";
import MaterialIcon from "@/components/MaterialIcon";
import { readStormsIndex, type StormSummary } from "@/lib/storm-index";

export const metadata = {
  title: "Gegenprobe: geomagnetische Stürme G1 bis G5 · Substurm-Vorhersage",
  description:
    "Rückblick auf die geomagnetischen Stürme der Stufen G1 bis G5 seit 2023: WINDMI-Modell-AL und Wahrscheinlichkeitsmodell gegen beobachtetes AL, nach Stufe getrennt.",
};

const LEVELS = ["G5", "G4", "G3", "G2", "G1"] as const;
type Level = (typeof LEVELS)[number];

const LEVEL_NAMES: Record<Level, string> = {
  G5: "G5 – extrem",
  G4: "G4 – schwer",
  G3: "G3 – stark",
  G2: "G2 – mäßig",
  G1: "G1 – gering",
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

interface LevelStats {
  level: Level;
  label: string;
  rows: StormSummary[];
  n: number;
  arv: number | null;
  arvLeOne: number;
  arvLeOneShare: number | null;
  cor: number | null;
  auc: number | null;
  brier: number | null;
  hitRate: number | null;
  baseRate: number | null;
  alertHours: number | null;
  falseAlerts: number | null;
  overestimates: number;
}

function levelStats(level: Level, storms: StormSummary[]): LevelStats {
  const rows = storms.filter((s) => s.level === level);
  const withArv = rows.filter((s) => s.arv !== null && Number.isFinite(s.arv));
  const arvLeOne = withArv.filter((s) => (s.arv as number) <= 1).length;
  return {
    level,
    label: LEVEL_NAMES[level],
    rows,
    n: rows.length,
    arv: median(rows.map((s) => s.arv)),
    arvLeOne,
    arvLeOneShare: withArv.length ? arvLeOne / withArv.length : null,
    cor: median(rows.map((s) => s.cor)),
    auc: median(rows.map((s) => s.auc)),
    brier: median(rows.map((s) => s.brier)),
    hitRate: median(rows.map((s) => s.hitRate)),
    baseRate: median(rows.map((s) => s.baseRate)),
    alertHours: median(rows.map((s) => s.alertHours)),
    falseAlerts: median(rows.map((s) => s.falseAlertEpisodesPerDay)),
    overestimates: rows.filter(
      (s) => s.alMinObs !== null && s.alMinModel !== null && s.alMinModel < s.alMinObs,
    ).length,
  };
}

function perLevel(stats: LevelStats[], pick: (s: LevelStats) => string): string {
  return stats.map((s) => `${s.level} ${pick(s)}`).join(" · ");
}

export default function StormsPage() {
  const index = readStormsIndex();
  const storms: StormSummary[] = index.storms;
  const stats = LEVELS.map((l) => levelStats(l, storms)).filter((s) => s.n > 0);
  const skipped = index.skipped ?? [];
  const aliases = index.aliases ?? [];
  const g5Count = storms.filter((s) => s.level === "G5").length;
  const arvMedian = median(storms.map((s) => s.arv));
  const corMedian = median(storms.map((s) => s.cor));
  const aucMin = minOf(storms.map((s) => s.auc));
  const aucMax = maxOf(storms.map((s) => s.auc));

  return (
    <main className="page">
      <header className="topbar">
        <div>
          <p className="muted back-links">
            <Link href="/" className="back-link">
              <MaterialIcon name="arrow_back" className="material-icon-sm" />
              Zur App
            </Link>
          </p>
          <h1>Gegenprobe: geomagnetische Stürme G1 bis G5</h1>
          <p className="subtitle">
            Alle Stürme seit 2023 mit Kp ≥ 5− (Stufen G1 bis G5) im Rückblick: WINDMI- und
            Wahrscheinlichkeitsmodell gegen beobachtetes AL, nach Stufe getrennt. Die Modelle
            wurden dafür nicht verändert.
          </p>
        </div>
        <span className="badge">Kein operationeller Warndienst</span>
      </header>

      <div className="card" style={{ marginTop: 12 }}>
        <h3>Was diese Gegenprobe zeigt</h3>
        <p className="muted">
          Das Wahrscheinlichkeitsmodell (Version 3.0.0) wurde auf 2001–2019 trainiert und auf
          2022–2024 getestet. Die Gegenprobe prüft mit derselben Methode, wo die Modelle bei
          schwachen, mäßigen, starken und extremen Stürmen brauchbare Werte liefern. Die Stürme
          2023–2024 fallen in den Testzeitraum, die von 2025–2026 liegen danach. Auswahl:{" "}
          {storms.length} Stürme seit 2023 mit Kp ≥ 5− (GFZ Kp), also Stufe G1 bis G5 (
          {stats.map((s) => `${s.n}× ${s.level}`).join(", ")}
          {g5Count === 1 ? "; G5 ist der Sturm im Mai 2024" : ""}). Kp-Slots mit höchstens 12 h
          Abstand bilden einen Sturm; die Stufe ist die höchste Kp-Stufe im Sturm.
          {skipped.length > 0
            ? ` ${skipped.length} Stürme hatten zu wenige Daten und sind nicht enthalten.`
            : ""}
        </p>

        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Stufe</th>
                <th className="num">Stürme</th>
                <th className="num">Median ARV</th>
                <th className="num">ARV ≤ 1</th>
                <th className="num">Median r</th>
                <th className="num">Median AUC</th>
                <th className="num">Median Brier</th>
                <th className="num">Median Onsets erkannt</th>
                <th className="num">Median Basisrate</th>
                <th className="num">Median Alarm-h</th>
                <th className="num">Median Fehlalarm/Tag</th>
              </tr>
            </thead>
            <tbody>
              {stats.map((s) => (
                <tr key={s.level}>
                  <td>{s.label}</td>
                  <td className="num">{s.n}</td>
                  <td className="num">{fmtNum(s.arv, 2)}</td>
                  <td className="num">
                    {s.arvLeOne}/{s.n} ({fmtPct(s.arvLeOneShare, 0)})
                  </td>
                  <td className="num">{fmtNum(s.cor, 2)}</td>
                  <td className="num">{fmtNum(s.auc, 3)}</td>
                  <td className="num">{fmtNum(s.brier, 3)}</td>
                  <td className="num">{fmtPct(s.hitRate, 0)}</td>
                  <td className="num">{fmtPct(s.baseRate, 0)}</td>
                  <td className="num">{fmtNum(s.alertHours, 1)}</td>
                  <td className="num">{fmtNum(s.falseAlerts, 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="muted" style={{ marginTop: 6 }}>
          Median je Stufe. ARV = mittlerer quadratischer Fehler geteilt durch die beobachtete
          AL-Varianz; ARV ≤ 1 heißt: Das Modell ist nicht schlechter als eine Vorhersage mit dem
          Mittelwert. r = Korrelation zwischen Modell-AL und beobachtetem AL. Basisrate = Anteil
          der 5-Minuten-Schritte mit einem AL-Onset in den nächsten 60 min.
        </p>

        <ul className="tight">
          <li>
            <strong>WINDMI:</strong> Median-ARV über alle Stürme {fmtNum(arvMedian, 2)},
            Median-Korrelation {fmtNum(corMedian, 2)}. Median-ARV nach Stufe:{" "}
            {perLevel(stats, (s) => fmtNum(s.arv, 2))}. Anteil mit ARV ≤ 1:{" "}
            {perLevel(stats, (s) => fmtPct(s.arvLeOneShare, 0))}. Ab welcher Stufe die Amplitude
            unzuverlässig wird, zeigt der Vergleich der Stufen: Bei kleinen und mäßigen Stürmen
            ist die AL-Schwankung im Fenster klein, deshalb streuen ARV und Korrelation stärker.
          </li>
          <li>
            <strong>Wahrscheinlichkeitsmodell (Schwelle 0,5):</strong> ROC-AUC über alle Stürme{" "}
            {fmtNum(aucMin, 2)} bis {fmtNum(aucMax, 2)}. Median-AUC nach Stufe:{" "}
            {perLevel(stats, (s) => fmtNum(s.auc, 3))}. Median erkannte Onsets:{" "}
            {perLevel(stats, (s) => fmtPct(s.hitRate, 0))}; Median-Basisrate:{" "}
            {perLevel(stats, (s) => fmtPct(s.baseRate, 0))}. In stärkeren Stürmen ist die
            Basisrate höher und die Trefferquote allein weniger aussagekräftig; vergleiche AUC,
            Brier-Score und Alarmstunden.
          </li>
          <li>
            <strong>Aussagekräftige Kennzahlen:</strong> Für WINDMI sind ARV, Korrelation und der
            Vergleich der AL-Minima aussagekräftig. Für das Wahrscheinlichkeitsmodell sind es
            ROC-AUC (Rangordnung), Brier-Score (Kalibrierung), Alarmstunden und Fehlalarme pro Tag.
            Onsets erkannt allein täuscht, wenn das Modell fast dauerhaft warnt.
          </li>
          <li>
            <strong>Grenzen:</strong> Als Sonnenwind-Eingabe dienen ACE-1-min-Echtzeitdaten am
            L1-Punkt (NOAA-SWPC-Archiv über NASA Solarsoft), auf Erde verschoben mit
            (1,5·10⁹ m − 10 R_E)/v und zu 5-min-Mitteln gemittelt. Das ersetzt keine OMNI-Daten:
            Die Zeitverschiebung ist genähert, die Daten sind vorläufig. AL und Dst stammen vom
            WDC Kyoto (vorläufig), Kp von GFZ Potsdam (CC BY 4.0). Die Stürme liegen außerhalb des
            Trainingszeitraums und der Testjahre; die Zahlen sind eine Gegenprobe, keine neue
            Validierung.
          </li>
        </ul>
        <p className="muted">
          Methode im Detail: {index.method.windmi} {index.method.probabilistic} Fenster: 24 h vor
          dem ersten bis 21 h nach dem letzten hohen Kp-Slot; WINDMI-Kennzahlen nach 12 h
          Einschwingzeit. Einzelheiten in <code>VALIDATION.md</code>.
        </p>
      </div>

      {stats.map((s) => {
        const open = s.level === "G5" || s.level === "G4" || s.level === "G3";
        return (
          <div className="card" style={{ marginTop: 14 }} key={s.level}>
            <div className="section-head" style={{ marginBottom: 4 }}>
              <h3>
                Stufe {s.label}: {s.n} {s.n === 1 ? "Sturm" : "Stürme"}
              </h3>
              <span className="muted">
                Median ARV {fmtNum(s.arv, 2)} · Median r {fmtNum(s.cor, 2)} · Median AUC{" "}
                {fmtNum(s.auc, 3)} · Median Onsets erkannt {fmtPct(s.hitRate, 0)}
              </span>
            </div>
            <details open={open}>
              <summary>
                {open ? "Tabelle ausblenden" : `Alle ${s.n} Stürme anzeigen`}
                <MaterialIcon name="expand_more" className="disclosure-icon" />
              </summary>
              <div className="table-scroll" style={{ marginTop: 8 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Sturm (UTC)</th>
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
                    {s.rows.map((row) => (
                      <tr key={row.slug}>
                        <td>
                          <Link href={`/sturm/${row.slug}`}>{row.dateLabel}</Link>
                        </td>
                        <td className="num">{row.kpMaxNotation}</td>
                        <td className="num">{fmtSigned(row.dstMin, 0)}</td>
                        <td className="num">{fmtSigned(row.alMinObs, 0)}</td>
                        <td className="num">{fmtSigned(row.alMinModel, 0)}</td>
                        <td className="num">{fmtNum(row.arv, 2)}</td>
                        <td className="num">{fmtNum(row.cor, 2)}</td>
                        <td className="num">{fmtNum(row.auc, 3)}</td>
                        <td className="num">
                          {fmtPct(row.hitRate, 0)} ({row.hits}/{row.onsets})
                        </td>
                        <td className="num">{fmtPct(row.baseRate, 0)}</td>
                        <td className="num">{fmtNum(row.alertHours, 1)}</td>
                        <td className="num">{fmtNum(row.falseAlertEpisodesPerDay, 2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </div>
        );
      })}

      <div className="card" style={{ marginTop: 14 }}>
        <div className="section-head" style={{ marginBottom: 4 }}>
          <h3>Hinweise zur Tabelle</h3>
          <span className="muted">
            {storms.length} Stürme · Stand {fmtUtc(index.generatedAt)}
          </span>
        </div>
        <p className="muted">
          AL-Werte in nT. Dst aus Kyoto-Stundenwerten (vorläufig). „Onsets erkannt“ bezieht sich
          auf Alarme mit Wahrscheinlichkeit ≥ 0,5 in den 60 min vor einem AL-Onset; ein Onset wird
          nur gezählt, wenn das 60-Minuten-Fenster im Sturmfenster liegt. Bei schwachen Stürmen
          kann ein Sturm wenige oder keine auswertbaren Onsets haben; dann steht dort „–“ oder
          0 %. „Fehlalarm/Tag“ sind Alarmphasen ohne Onset in den nächsten 60 min, geteilt durch
          die Fensterlänge in Tagen. Ein Sturm, der an einem Tag beginnt, an dem schon ein
          früherer Sturm begonnen hat, trägt die Startstunde im Link (z. B. -21).
        </p>
      </div>

      {aliases.length > 0 ? (
        <div className="card" style={{ marginTop: 14 }}>
          <h3>Frühere Adressen</h3>
          <p className="muted">
            Durch die einheitliche Auswahlregel haben sich einige Adressen geändert. Alte Links
            leiten automatisch auf die neuen Seiten weiter; die alten Adressen bleiben gültig.
          </p>
          <ul className="tight">
            {aliases.map((a) => {
              const target = storms.find((s) => s.slug === a.to);
              return (
                <li key={a.from}>
                  <code>/sturm/{a.from}</code> →{" "}
                  <Link href={`/sturm/${a.to}`}>{target ? target.dateLabel : a.to}</Link>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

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
          Substurm-Vorhersage · Gegenprobe G1–G5-Stürme · Zeiten in UTC · Kein operationeller
          Warndienst.
        </p>
        <AppVersion />
      </footer>
    </main>
  );
}
