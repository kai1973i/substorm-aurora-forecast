"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import LineChart from "@/components/LineChart";
import MaterialIcon from "@/components/MaterialIcon";
import groundValRaw from "../../public/data/validation-ground-substorm.json";
import {
  analyzeRing,
  fetchGroundRing,
  ONSET_RECENT_MINUTES,
  RING_DISPLAY_MINUTES,
  RING_MIN_STATIONS,
  RING_STATIONS,
  ringState,
  type GroundRingData,
  type RingAnalysis,
  type RingState,
} from "@/lib/ground-substorm";

interface GroundValidation {
  year: number;
  alOnsetsEvaluable: number;
  matchedAlOnsets: number;
  hitRate: number | null;
  matchedGroundOnsets: number;
  precision: number | null;
  correlationIlAl: number | null;
  offsetMedianMin: number | null;
  method: { matchWindowMin: number };
}

const groundVal = groundValRaw as unknown as GroundValidation;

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

function fmtPct(x: number | null): string {
  if (x === null || !Number.isFinite(x)) return "–";
  return `${(x * 100).toLocaleString("de-DE", { maximumFractionDigits: 1 })} %`;
}

interface Result {
  ring: GroundRingData;
  analysis: RingAnalysis;
  state: RingState;
  now: number;
}

const STALE_MINUTES = 90;

export default function GroundSubstorm() {
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const now = Date.now();
      const ring = await fetchGroundRing(now);
      if (ring.series.length === 0) {
        throw new Error("Keine Ring-Station liefert Daten.");
      }
      const analysis = analyzeRing(ring.series, now);
      setResult({ ring, analysis, state: ringState(analysis, now), now });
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

  const shown = useMemo(() => {
    if (!result) return null;
    const a = result.analysis;
    const from = Math.max(0, a.times.length - RING_DISPLAY_MINUTES);
    return {
      times: a.times.slice(from),
      il: a.il.slice(from),
      from,
    };
  }, [result]);

  const stationRows = useMemo(() => {
    if (!result) return [];
    const a = result.analysis;
    return RING_STATIONS.map((meta) => {
      const d = a.delta[meta.code];
      let idx = -1;
      if (d) {
        for (let i = a.times.length - 1; i >= 0; i--) {
          if (d[i] !== null) {
            idx = i;
            break;
          }
        }
      }
      const time = idx >= 0 ? a.times[idx] : null;
      return {
        meta,
        value: idx >= 0 && d ? d[idx] : null,
        time,
        ageMin: time !== null ? (result.now - time) / 60_000 : null,
        shownInWindow: idx >= shown!.from,
      };
    });
  }, [result, shown]);

  if (error && !result) {
    return (
      <div className="card" style={{ marginTop: 12 }}>
        <h3>Substurmerkennung vom Boden: Breitengrad-Ring</h3>
        <div className="alert error">
          Ring-Daten konnten nicht geladen werden: {error}
        </div>
      </div>
    );
  }

  if (!result || !shown) {
    return (
      <div className="card" style={{ marginTop: 12 }}>
        <h3>Substurmerkennung vom Boden: Breitengrad-Ring</h3>
        <div className="alert">Ring-Daten werden geladen …</div>
      </div>
    );
  }

  const { analysis, state, ring } = result;
  const stale = state.ageMinutes === null || state.ageMinutes > STALE_MINUTES;
  const lastOnset = state.lastOnset;
  const lastOnsetAgeMin = lastOnset !== null ? (state.indexTime ?? result.now) - lastOnset : null;
  const used = analysis.usedStations;
  const failed = ring.failed;

  return (
    <div className="card" style={{ marginTop: 12 }}>
      <div className="section-head" style={{ marginBottom: 4 }}>
        <div>
          <h3>Substurmerkennung vom Boden: Breitengrad-Ring</h3>
          <p className="muted" style={{ margin: 0 }}>
            Sieben INTERMAGNET-Stationen auf einem Breitengrad-Gürtel bei 63–69° geomagnetischer
            Breite, von Alaska über Kanada und Grönland bis Skandinavien. Die untere Einhüllende
            der horizontalen Störungen (IL) zeigt negative Buchten des Polarlicht-Elektrojets.
          </p>
        </div>
        <button
          type="button"
          className="btn-with-icon"
          onClick={() => void load()}
          disabled={loading}
        >
          <MaterialIcon name="refresh" />
          {loading ? "Lädt …" : "Ring aktualisieren"}
        </button>
      </div>

      {error ? (
        <div className="alert warn" style={{ marginTop: 8 }}>
          Letzte Aktualisierung fehlgeschlagen: {error}
        </div>
      ) : null}

      {stale ? (
        <div className="alert warn">
          Keine aktuellen Ring-Daten: der letzte gemeinsame Wert ist
          {state.indexTime !== null ? ` von ${fmtClock(state.indexTime)}` : ""}
          {state.ageMinutes !== null
            ? ` (${Math.round(state.ageMinutes)} min alt)`
            : " nicht verfügbar"}
          . Mindestens einige Stationen melden gerade nicht oder verspätet. Der letzte Stand:
          IL = {fmtSigned(state.indexNow)} nT
          {lastOnset !== null ? `, letzter Onset ${fmtClock(lastOnset)}` : ""}.
        </div>
      ) : state.active ? (
        <div className="alert error">
          <strong>Substurm erkannt.</strong> Letzter Boden-Onset um {fmtClock(lastOnset)}
          {lastOnsetAgeMin !== null ? ` (vor ${Math.round(lastOnsetAgeMin)} min)` : ""}. Der
          Index IL liegt aktuell bei {fmtSigned(state.indexNow)} nT
          {state.lowestStation ? ` (niedrigster Wert: ${state.lowestStation})` : ""}. Ein Onset
          wird bestätigt, sobald die Bucht etwa 30 min lang angehalten hat; das ist keine
          Vorhersage.
        </div>
      ) : (
        <div className="alert">
          <strong>Kein neuer Substurm erkannt.</strong> In den letzten {ONSET_RECENT_MINUTES}{" "}
          Minuten bis {fmtClock(state.indexTime)} gibt es keinen bestätigten Boden-Onset. Der
          Index IL liegt aktuell bei {fmtSigned(state.indexNow)} nT
          {state.lowestStation ? ` (niedrigster Wert: ${state.lowestStation})` : ""}.
        </div>
      )}

      <div className="grid grid-2" style={{ marginTop: 10 }}>
        <div>
          <div className="card-label">Index IL (Minimum über den Ring)</div>
          <div className="big">
            {fmtSigned(state.indexNow)} <small>nT</small>
          </div>
          <dl className="kv" style={{ marginTop: 8 }}>
            <dt>Stand</dt>
            <dd>{fmtClock(state.indexTime)}</dd>
            <dt>Niedrigste Station</dt>
            <dd>{state.lowestStation ?? "–"}</dd>
            <dt>Stationen im Index</dt>
            <dd>
              {used.length} von {RING_STATIONS.length}
              {used.length > 0 ? ` (${used.join(", ")})` : ""}
            </dd>
            <dt>Onsets im Analysefenster (6 h)</dt>
            <dd>{analysis.onsets.length}</dd>
            <dt>Letzter Onset</dt>
            <dd>{lastOnset !== null ? fmtClock(lastOnset) : "–"}</dd>
          </dl>
        </div>
        <div>
          <div className="card-label">Onsets in den letzten 3 Stunden</div>
          {state.recentOnsets.length === 0 ? (
            <p className="muted" style={{ marginTop: 4 }}>
              Keine bestätigten Onsets im Anzeigefenster.
            </p>
          ) : (
            <ul className="tight" style={{ marginTop: 4 }}>
              {[...state.recentOnsets].reverse().map((t) => (
                <li key={t}>
                  {fmtClock(t)}
                  {state.indexTime !== null
                    ? ` (vor ${Math.max(0, Math.round((state.indexTime - t) / 60_000))} min)`
                    : ""}
                </li>
              ))}
            </ul>
          )}
          <p className="muted" style={{ marginTop: 8 }}>
            Onset-Regeln nach Newell &amp; Gjerloev (2011), wie für AL: Abfall um mehr als
            15/30/45 nT in 1/2/3 min und im Mittel mehr als 100 nT in den folgenden 26 min.
          </p>
        </div>
      </div>

      <div style={{ marginTop: 10 }}>
        <LineChart
          times={shown.times}
          timeMode="hm"
          unit="nT"
          height={230}
          ariaLabel="Boden-Index IL des Breitengrad-Rings über die letzten drei Stunden"
          series={[
            {
              name: "IL Ring (nT), Minimum von ΔX über die Stationen",
              color: "var(--bad)",
              values: shown.il,
            },
          ]}
        />
      </div>

      <div className="table-scroll" style={{ marginTop: 10 }}>
        <table>
          <thead>
            <tr>
              <th>Station</th>
              <th className="num">Geomag. Breite</th>
              <th className="num">Länge</th>
              <th className="num">ΔX zuletzt</th>
              <th className="num">Stand</th>
            </tr>
          </thead>
          <tbody>
            {stationRows.map((r) => (
              <tr key={r.meta.code}>
                <td>
                  <strong>{r.meta.code}</strong>{" "}
                  <span className="muted">
                    {r.meta.name} · {r.meta.latitude.toFixed(2)}°N{" "}
                    {Math.abs(r.meta.longitude).toFixed(2)}°{r.meta.longitude >= 0 ? "E" : "W"}
                  </span>
                </td>
                <td className="num">{r.meta.geomagLatitude.toFixed(1)}°</td>
                <td className="num">
                  {Math.abs(r.meta.longitude).toFixed(1)}°{r.meta.longitude >= 0 ? "E" : "W"}
                </td>
                <td className="num">{fmtSigned(r.value)} nT</td>
                <td className="num">
                  {r.time !== null
                    ? r.shownInWindow
                      ? fmtClock(r.time)
                      : `${fmtClock(r.time)} (alt)`
                    : "keine Daten"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted" style={{ marginTop: 8 }}>
        ΔX = X (Nordkomponente) minus Median der 2 Stunden [−120, −60] min vor dem jeweiligen
        Zeitpunkt. IL = Minimum über alle Stationen mit gültigem ΔX (mindestens{" "}
        {RING_MIN_STATIONS} Stationen). Daten: INTERMAGNET „best-avail“ 1-min-Werte (xyzf) über
        den BGS-Dienst GIN/HAPI, Quellenangabe der Observatorien erforderlich, vorläufig. Im
        Vergleichsjahr {groundVal.year} wurden {fmtPct(groundVal.hitRate)} der AL-Onsets innerhalb
        von ±{groundVal.method.matchWindowMin} min erkannt
        ({groundVal.matchedAlOnsets}/{groundVal.alOnsetsEvaluable}), die Korrelation von IL und AL
        ist {groundVal.correlationIlAl !== null ? groundVal.correlationIlAl.toFixed(2) : "–"}.
        Die Boden-Erkennung ist unabhängig von der Wahrscheinlichkeit aus dem Sonnenwind und
        ersetzt keine amtliche Warnung. Fenster: {fmtDateTime(new Date(analysis.startMs).toISOString())}{" "}
        bis {fmtDateTime(new Date(analysis.endMs).toISOString())} · geladen um{" "}
        {fmtDateTime(ring.fetchedAt)}.
        {failed.length > 0
          ? ` Nicht geladen: ${failed.map((f) => `${f.code} (${f.message})`).join("; ")}.`
          : ""}
      </p>
    </div>
  );
}
