"use client";

import { useCallback, useEffect, useState } from "react";
import LineChart from "@/components/LineChart";
import {
  fetchMagnetometers,
  summarizeNetwork,
  type MagnetometerData,
  type MagnetometerNetwork,
  type MagnetometerStation,
} from "@/lib/magnetometer";

function fmtClock(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "–";
  return (
    new Date(ms).toLocaleTimeString("de-DE", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    }) + " UTC"
  );
}

function fmtDateTime(iso: string): string {
  const d = new Date(iso);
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

function fmtSigned(x: number | null, digits = 1): string {
  if (x === null || !Number.isFinite(x)) return "–";
  const s = x.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${x >= 0 ? "+" : ""}${s}`;
}

function NetworkPanel({
  title,
  subtitle,
  network,
  selectedCode,
  onSelect,
  color,
  loading,
}: {
  title: string;
  subtitle: string;
  network: MagnetometerNetwork;
  selectedCode: string;
  onSelect: (code: string) => void;
  color: string;
  loading: boolean;
}) {
  const station: MagnetometerStation | null =
    network.stations.find((s) => s.code === selectedCode) ?? network.stations[0] ?? null;
  const summary = summarizeNetwork(network);
  return (
    <div className="card">
      <div className="section-head" style={{ marginBottom: 4 }}>
        <div>
          <h3>{title}</h3>
          <p className="muted" style={{ margin: 0 }}>{subtitle}</p>
        </div>
        <span className="muted">
          {network.latestTime !== null
            ? `Letzter Wert ${fmtClock(network.latestTime)}`
            : loading
              ? "Lädt …"
              : "Keine Daten"}
        </span>
      </div>

      {network.error ? (
        <div className="alert warn" style={{ marginTop: 8 }}>
          {network.error}
        </div>
      ) : null}

      {summary.freshStations > 0 ? (
        <p className="muted" style={{ marginTop: 8 }}>
          Stationsmedian der letzten 10 min: ΔX{" "}
          {summary.medianDeltaX === null ? "–" : fmtSigned(summary.medianDeltaX)} nT,
          Änderung{" "}
          {summary.medianChange10 === null ? "–" : fmtSigned(summary.medianChange10)} nT ·{" "}
          {summary.freshStations}/{summary.totalStations} aktuelle Stationen
          <br />
          Medianänderung: 30 min{" "}
          {summary.medianChange30 === null ? "–" : fmtSigned(summary.medianChange30)} nT,
          60 min{" "}
          {summary.medianChange60 === null ? "–" : fmtSigned(summary.medianChange60)} nT
        </p>
      ) : null}

      {station ? (
        <>
          <div className="chips" role="group" aria-label={`Stationen ${title}`}>
            {network.stations.map((s) => (
              <button
                key={s.code}
                type="button"
                className={`chip${s.code === station.code ? " active" : ""}`}
                onClick={() => onSelect(s.code)}
                title={s.name}
              >
                {s.code}
              </button>
            ))}
          </div>
          <div className="station-head">
            <strong>{station.code}</strong>{" "}
            <span className="muted">
              {station.name} · {station.latitude.toFixed(2)}°N,{" "}
              {Math.abs(station.longitude).toFixed(2)}°{station.longitude >= 0 ? "E" : "W"}
            </span>
          </div>
          <p className="muted" style={{ margin: "2px 0 0" }}>
            Datenabdeckung im 2-h-Fenster: {station.coveragePercent.toLocaleString("de-DE", { maximumFractionDigits: 0 })} %
          </p>
          {station.latest ? (
            <dl className="kv" style={{ marginTop: 6 }}>
              <dt>ΔX aktuell</dt>
              <dd>{fmtSigned(station.latest.deltaX)} nT</dd>
              <dt>Änderung der letzten 10 min</dt>
              <dd>{fmtSigned(station.latest.change10)} nT</dd>
              <dt>Änderung der letzten 30 min</dt>
              <dd>{fmtSigned(station.latest.change30)} nT</dd>
              <dt>Änderung der letzten 60 min</dt>
              <dd>
                {fmtSigned(station.latest.change60)} nT
              </dd>
              <dt>Stand</dt>
              <dd>{fmtClock(station.latest.time)}</dd>
            </dl>
          ) : null}
          <div style={{ marginTop: 10 }}>
            <LineChart
              times={station.times}
              timeMode="hm"
              unit="nT"
              height={230}
              ariaLabel={`Magnetometer ${station.code}: Delta X der letzten zwei Stunden`}
              series={[
                {
                  name: `ΔX ${station.code} (nT)`,
                  color,
                  values: station.deltaX,
                },
              ]}
            />
          </div>
        </>
      ) : (
        <div className="chart-empty" style={{ marginTop: 10 }}>
          Keine gültigen Magnetometerwerte verfügbar.
        </div>
      )}
    </div>
  );
}

export default function LiveMagnetometers() {
  const [data, setData] = useState<MagnetometerData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [fmiCode, setFmiCode] = useState("KEV");
  const [usgsCode, setUsgsCode] = useState("BRW");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await fetchMagnetometers());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unbekannter Fehler");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      void load();
    }, 120_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const bothEmpty = data !== null && data.fmi.stations.length === 0 && data.usgs.stations.length === 0;

  return (
    <section id="magnetometer" role="tabpanel" aria-labelledby="tab-magnetometer">
      <div className="section-head">
        <div>
          <h2>Live-Magnetometer: Finnland und Alaska</h2>
          <p className="muted">
            Bodenmessungen der X-Komponente (Nordrichtung) von FMI und USGS. Sie zeigen die
            aktuelle magnetische Unruhe in zwei Längensektoren des Polarlichtgürtels. Die Anzeige
            ist vorläufig und fließt nicht in die Substurm-Wahrscheinlichkeit ein.
          </p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading}>
          {loading ? "Lädt …" : "Magnetometer aktualisieren"}
        </button>
      </div>

      {error ? (
        <div className="alert error">
          Magnetometerdaten konnten nicht geladen werden: {error}
        </div>
      ) : null}

      {loading && !data ? <div className="alert">Magnetometerdaten werden geladen …</div> : null}

      {data && bothEmpty ? (
        <div className="alert error">
          Beide Magnetometerquellen sind derzeit nicht erreichbar. Bitte später erneut versuchen.
        </div>
      ) : null}

      {data && !bothEmpty ? (
        <>
          <div className="two-col">
            <NetworkPanel
              title="FMI · Finnland"
              subtitle="1-Minuten-Werte, Stationen im Bereich 60–70°N"
              network={data.fmi}
              selectedCode={fmiCode}
              onSelect={setFmiCode}
              color="var(--accent)"
              loading={loading}
            />
            <NetworkPanel
              title="USGS · Alaska"
              subtitle="1-Minuten-Werte, Barrow, Deadhorse und College"
              network={data.usgs}
              selectedCode={usgsCode}
              onSelect={setUsgsCode}
              color="var(--warn)"
              loading={loading}
            />
          </div>

          <p className="muted" style={{ marginTop: 8 }}>
            ΔX ist die X-Komponente minus dem Median der ersten 10 Minuten im 2-Stunden-Fenster.
            Starke Ausschläge zeigen Ströme in der Ionosphäre. Ein einzelner Ausschlag an einer
            Station ist kein sicherer Onset-Nachweis. Fenster: {fmtDateTime(data.windowStart)} bis{" "}
            {fmtDateTime(data.windowEnd)} · geladen um {fmtDateTime(data.fetchedAt)} · automatische
            Aktualisierung alle 2 Minuten.
          </p>
          <p className="muted">
            Quellen: Finnish Meteorological Institute, Open Data (CC BY 4.0) und USGS Geomagnetism
            Program (Public Domain). Vorläufige Daten; keine amtliche Warnung.
          </p>
        </>
      ) : null}
    </section>
  );
}
