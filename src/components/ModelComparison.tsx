"use client";

import { useEffect, useState } from "react";
import ReliabilityDiagram, {
  type ReliabilityPoint,
} from "@/components/ReliabilityDiagram";

interface ComparisonMetric {
  auc: number;
  brier: number;
  hitRate: number;
  falseAlertEpisodesPerDay: number;
}

interface ComparisonData {
  onsetModels: {
    period: string;
    alTrained: ComparisonMetric;
    smlTrained: ComparisonMetric;
    thresholds: { al: number; sml: number };
  };
  supermagModels: {
    period: string;
    variants: { id: string; label: string; al: ComparisonMetric; sml: ComparisonMetric }[];
    yearly: {
      year: string;
      variants: { id: string; metric: ComparisonMetric }[];
    }[];
  };
  backtestCalibration: {
    period: string;
    al: { points: ReliabilityPoint[]; counts: number[] } | null;
    sml: { points: ReliabilityPoint[]; counts: number[] } | null;
  };
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object"
    ? (value as Record<string, unknown>)
    : null;
}

function atPath(value: unknown, path: string[]): unknown {
  let current = value;
  for (const key of path) {
    const obj = record(current);
    if (!obj || !(key in obj)) return null;
    current = obj[key];
  }
  return current;
}

function metricAt(
  value: unknown,
  metricPath: string[],
  eventPath: string[] = metricPath,
): ComparisonMetric | null {
  const metric = record(atPath(value, metricPath));
  const eventMetric = record(atPath(value, eventPath));
  const events = record(eventMetric?.events);
  const auc = metric?.auc;
  const brier = metric?.brier;
  const hitRate = events?.hitRate;
  const falseAlertEpisodesPerDay = events?.falseAlertEpisodesPerDay;
  if (
    !metric ||
    !events ||
    typeof auc !== "number" ||
    !Number.isFinite(auc) ||
    typeof brier !== "number" ||
    !Number.isFinite(brier) ||
    typeof hitRate !== "number" ||
    typeof falseAlertEpisodesPerDay !== "number"
  ) {
    return null;
  }
  return {
    auc,
    brier,
    hitRate,
    falseAlertEpisodesPerDay,
  };
}

function calibrationAt(
  value: unknown,
  path: string[],
): { points: ReliabilityPoint[]; counts: number[] } | null {
  const raw = atPath(value, path);
  if (!Array.isArray(raw)) return null;
  const points: ReliabilityPoint[] = [];
  const counts: number[] = [];
  for (const item of raw) {
    const bin = record(item);
    if (
      !bin ||
      typeof bin.meanPredicted !== "number" ||
      typeof bin.observedRate !== "number" ||
      typeof bin.observedLower95 !== "number" ||
      typeof bin.observedUpper95 !== "number" ||
      typeof bin.n !== "number"
    ) {
      return null;
    }
    points.push({
      predicted: bin.meanPredicted,
      observed: bin.observedRate,
      lower95: bin.observedLower95,
      upper95: bin.observedUpper95,
    });
    counts.push(bin.n);
  }
  return points.length ? { points, counts } : null;
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.json();
}

async function loadComparison(): Promise<ComparisonData> {
  const base = document.baseURI;
  const [sml, supermag, validation] = await Promise.all([
    fetchJson(new URL("data/validation-sml-model.json", base).toString()),
    fetchJson(new URL("data/validation-supermag-phase2.json", base).toString()),
    fetchJson(new URL("data/validation-live.json", base).toString()),
  ]);
  const onsetMetrics = metricAt(
    sml,
    ["pooled", "AL", "testAL"],
    ["matchedOperatingPoint", "alModel", "evalAL"],
  );
  const smlMetrics = metricAt(
    sml,
    ["pooled", "SML", "testAL"],
    ["matchedOperatingPoint", "smlModel", "evalAL"],
  );
  const alThreshold = atPath(sml, ["matchedOperatingPoint", "alModelThreshold"]);
  const smlThreshold = atPath(sml, ["matchedOperatingPoint", "smlModelThreshold"]);
  if (
    !onsetMetrics ||
    !smlMetrics ||
    typeof alThreshold !== "number" ||
    typeof smlThreshold !== "number"
  ) {
    throw new Error("Die AL/SML-Vergleichsdaten haben ein unerwartetes Format.");
  }

  const variantDefinitions = [
    { id: "A", label: "Solarwind-Baseline" },
    { id: "B", label: "+ SuperMAG-Indizes" },
    { id: "C", label: "+ MLT-Sektoren" },
    { id: "D", label: "+ WINDMI-Abweichung" },
  ];
  const variants = variantDefinitions.map(({ id, label }) => {
    const al = metricAt(supermag, ["testMatched", id, "AL"]);
    const smlMetric = metricAt(supermag, ["testMatched", id, "SML"]);
    if (!al || !smlMetric) {
      throw new Error(`Vergleichsdaten für Variante ${id} fehlen.`);
    }
    return { id, label, al, sml: smlMetric };
  });
  const yearly = ["2016", "2017", "2018"].map((year) => ({
    year,
    variants: variantDefinitions.map(({ id }) => {
      const metric = metricAt(supermag, [
        "byYear",
        year,
        "variants",
        id,
        "matched",
        "AL",
      ]);
      if (!metric) {
        throw new Error(`Jahresvergleich ${year}, Variante ${id} fehlt.`);
      }
      return { id, metric };
    }),
  }));

  return {
    onsetModels: {
      period: "2002–2004 (außerhalb des Trainings), gleiches Alarmvolumen",
      alTrained: onsetMetrics,
      smlTrained: smlMetrics,
      thresholds: { al: alThreshold, sml: smlThreshold },
    },
    supermagModels: {
      period: "Test 2016–2018, Schwelle nur in 2014–2015 gewählt",
      variants,
      yearly,
    },
    backtestCalibration: {
      period: "Rücktest 2002–2004",
      al: calibrationAt(validation, ["pooled", "AL", "calibration"]),
      sml: calibrationAt(validation, ["pooled", "SML", "calibration"]),
    },
  };
}

function percent(value: number): string {
  return `${(value * 100).toLocaleString("de-DE", { maximumFractionDigits: 1 })} %`;
}

function score(value: number): string {
  return value.toLocaleString("de-DE", {
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  });
}

function ModelRows({
  rows,
}: {
  rows: { label: string; metric: ComparisonMetric }[];
}) {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Modell</th>
            <th className="num">ROC-AUC</th>
            <th className="num">Brier</th>
            <th className="num">Onsets erkannt</th>
            <th className="num">Fehlalarm-Episoden/Tag</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ label, metric }) => (
            <tr key={label}>
              <td>{label}</td>
              <td className="num">{score(metric.auc)}</td>
              <td className="num">{score(metric.brier)}</td>
              <td className="num">{percent(metric.hitRate)}</td>
              <td className="num">{metric.falseAlertEpisodesPerDay.toLocaleString("de-DE", { maximumFractionDigits: 3 })}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function ModelComparison() {
  const [data, setData] = useState<ComparisonData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    loadComparison()
      .then((result) => {
        if (active) setData(result);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Modellvergleiche konnten nicht geladen werden.");
        }
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section id="modelle" role="tabpanel" aria-labelledby="tab-modelle">
      <div className="section-head">
        <div>
          <h2>Offline-Modellvergleiche</h2>
          <p className="muted">
            Historische, zeitlich getrennte Tests. Keine der Vergleichsvarianten ist in der
            Live-Prognose aktiviert.
          </p>
        </div>
      </div>
      {error ? <div className="alert error">{error}</div> : null}
      {!data && !error ? <div className="alert">Vergleichsdaten werden geladen …</div> : null}
      {data ? (
        <>
          <div className="card">
            <h3>Training auf AL- oder SML-Onsets</h3>
            <p className="muted">
              {data.onsetModels.period}. Ziel sind AL-Onsets; gleiche Zahl von Alarm-Schritten
              wie beim AL-Modell bei Schwelle 0,5. Verwendete Schwellen: AL{" "}
              {data.onsetModels.thresholds.al.toLocaleString("de-DE")} und SML{" "}
              {data.onsetModels.thresholds.sml.toLocaleString("de-DE")}.
            </p>
            <ModelRows
              rows={[
                { label: "AL-trainiert", metric: data.onsetModels.alTrained },
                { label: "SML-trainiert", metric: data.onsetModels.smlTrained },
              ]}
            />
          </div>
          <div className="card" style={{ marginTop: 14 }}>
            <h3>Out-of-sample-Kalibrierung</h3>
            <p className="muted">
              Zuverlässigkeitsdiagramm für den Rücktest 2002–2004. Die Balken zeigen Wilson-95-%-
              Intervalle der beobachteten Rate; das Diagonalband entspricht perfekter Kalibrierung.
            </p>
            {data.backtestCalibration.al && data.backtestCalibration.sml ? (
              <div className="two-col">
                {([
                  ["AL-Onsets", data.backtestCalibration.al],
                  ["SML-Onsets", data.backtestCalibration.sml],
                ] as const).map(([label, calibration]) => (
                  <div key={label}>
                    <h3>{label}</h3>
                    <ReliabilityDiagram
                      label={`${label}: out-of-sample Zuverlässigkeitsdiagramm`}
                      points={calibration.points}
                    />
                    <p className="muted">
                      Bin-Stichproben: {calibration.counts.join(", ")}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted">
                Die archivierte Validierungsdatei enthält noch keine gebinnten Kalibrierungsdaten.
                Nach einem erneuten Lauf von <code>scripts/validate-live.mjs</code> mit den
                Quelldaten wird das Diagramm hier eingeblendet.
              </p>
            )}
          </div>
          <div className="card" style={{ marginTop: 14 }}>
            <h3>Zusätzliche SuperMAG-Merkmale</h3>
            <p className="muted">
              {data.supermagModels.period}; die Schwelle wurde im Testzeitraum nicht nachjustiert.
              Die SML-Kennzahlen sind nicht unabhängig, weil SML auch als Merkmal verwendet wird.
            </p>
            <h3>AL-Onsets</h3>
            <ModelRows
              rows={data.supermagModels.variants.map(({ id, label, al }) => ({
                label: `${id}: ${label} · AL-Ziel`,
                metric: al,
              }))}
            />
            <h3 style={{ marginTop: 16 }}>SML-Onsets (nicht unabhängig)</h3>
            <ModelRows
              rows={data.supermagModels.variants.map(({ id, label, sml }) => ({
                label: `${id}: ${label} · SML-Ziel`,
                metric: sml,
              }))}
            />
            <h3 style={{ marginTop: 16 }}>Jahreswerte (AL-Onsets)</h3>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Variante</th>
                    {data.supermagModels.yearly.map(({ year }) => (
                      <th className="num" key={year}>{year}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.supermagModels.variants.map(({ id, label }) => (
                    <tr key={id}>
                      <td>{id}: {label}</td>
                      {data.supermagModels.yearly.map(({ year, variants }) => {
                        const metric = variants.find((variant) => variant.id === id)?.metric;
                        return (
                          <td className="num" key={year}>
                            {metric
                              ? `${percent(metric.hitRate)} · ${metric.falseAlertEpisodesPerDay.toLocaleString("de-DE", { maximumFractionDigits: 3 })}/Tag`
                              : "–"}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted" style={{ marginTop: 10 }}>
              Ein kleiner Gesamteffekt kann zwischen Einzeljahren schwanken. Für A–D gilt: mehr
              Merkmale sind nur dann sinnvoll, wenn diese Quellen zuverlässig und in Echtzeit
              verfügbar sind. Die Live-App nutzt weiterhin nur das Solarwind-Basismodell.
            </p>
          </div>
        </>
      ) : null}
    </section>
  );
}
