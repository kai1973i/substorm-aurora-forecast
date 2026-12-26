"use client";

import { useCallback, useEffect, useState } from "react";
import LineChart from "@/components/LineChart";
import MaterialIcon from "@/components/MaterialIcon";
import GroundSubstorm from "@/components/GroundSubstorm";
import {
  fetchMagnetometers,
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
          {station.latest ? (
            <dl className="kv" style={{ marginTop: 6 }}>
              <dt>ΔX aktuell</dt>
              <dd>{fmtSigned(station.latest.deltaX)} nT</dd>
              <dt>Änderung der letzten 10 min</dt>
              <dd>{fmtSigned(station.latest.change10)} nT</dd>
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
  const [intlCode, setIntlCode] = useState("SOD");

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

  const bothEmpty =
    data !== null &&
    data.fmi.stations.length === 0 &&
    data.usgs.stations.length === 0 &&
    data.intermagnet.stations.length === 0;

  return (
    <section id="magnetometer" role="tabpanel" aria-labelledby="tab-magnetometer">
      <div className="section-head">
        <div>
          <h2>Substurmerkennung vom Boden und Live-Magnetometer</h2>
          <p className="muted">
            Oben erkennt ein Ring aus Magnetometern auf einem geomagnetischen Breitengrad
            Substürme direkt am Boden. Darunter zeigen Bodenmessungen der X-Komponente
            (Nordrichtung) von FMI, USGS und INTERMAGNET die aktuelle magnetische Unruhe in
            mehreren Längensektoren des Polarlichtgürtels: Finnland, Alaska sowie Nordeuropa und
            Svalbard. Die Daten sind vorläufig; die Boden-Erkennung ist unabhängig von der
            Wahrscheinlichkeit aus dem Sonnenwind und fließt nicht in das Wahrscheinlichkeitsmodell
            ein.
          </p>
        </div>
        <button
          type="button"
          className="btn-with-icon"
          onClick={() => void load()}
          disabled={loading}
        >
          <MaterialIcon name="refresh" />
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
            Alle Magnetometerquellen sind derzeit nicht erreichbar. Bitte später erneut versuchen.
          </div>
      ) : null}

      <GroundSubstorm />

      {data && !bothEmpty ? (
        <>
          <div className="grid grid-3">
            <NetworkPanel
              title="FMI · Finnland"
              subtitle="1-Minuten-Werte, Stationen im Bereich 55–70°N"
              network={data.fmi}
              selectedCode={fmiCode}
              onSelect={setFmiCode}
              color="var(--accent)"
              loading={loading}
            />
            <NetworkPanel
              title="USGS · Alaska"
              subtitle="1-Minuten-Werte, Barrow, Deadhorse, College, Sitka und Shumagin"
              network={data.usgs}
              selectedCode={usgsCode}
              onSelect={setUsgsCode}
              color="var(--warn)"
              loading={loading}
            />
            <NetworkPanel
              title="INTERMAGNET · Nordeuropa und Svalbard"
              subtitle="1-Minuten-Werte, Sodankylä, Kiruna, Abisko, Lycksele und Hornsund"
              network={data.intermagnet}
              selectedCode={intlCode}
              onSelect={setIntlCode}
              color="var(--violet)"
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
            Quellen: Finnish Meteorological Institute, Open Data (CC BY 4.0), USGS Geomagnetism
            Program (Public Domain) und INTERMAGNET über den BGS-Dienst GIN/HAPI (frei verfügbar,
            Quellenangabe der Observatorien erforderlich). Die INTERMAGNET-Kurven enden am
            letzten gemeldeten Wert der Station und können wenige Minuten bis etwa eine Stunde
            zurückliegen. Vorläufige Daten; keine amtliche Warnung.
          </p>
        </>
      ) : null}
    </section>
  );
}
