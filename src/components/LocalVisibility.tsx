"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import {
  findNearbyOvationProbability,
  getOvationNeighborhood,
  loadSavedLocation,
  OVATION_URL,
  parseOvationForecast,
  saveLocation,
  solarElevationDegrees,
  solarLightCondition,
  type GeographicLocation,
  type NearbyOvationProbability,
  type OvationForecast,
} from "@/lib/local-visibility";

function fmtTime(value: string): string {
  return new Date(value).toLocaleString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  }) + " UTC";
}

export default function LocalVisibility() {
  const [location, setLocation] = useState<GeographicLocation | null>(null);
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [forecast, setForecast] = useState<OvationForecast | null>(null);
  const [nearby, setNearby] = useState<NearbyOvationProbability | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadOvation = useCallback(async (point: GeographicLocation) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(OVATION_URL, {
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) throw new Error(`NOAA OVATION antwortete mit HTTP ${response.status}.`);
      const data = parseOvationForecast(await response.json());
      setForecast(data);
      setNearby(findNearbyOvationProbability(data, point));
    } catch (e) {
      setError(e instanceof Error ? e.message : "NOAA-OVATION-Daten konnten nicht geladen werden.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    try {
      const saved = loadSavedLocation(window.localStorage);
      if (saved) {
        setLocation(saved);
        setLatitude(String(saved.latitude));
        setLongitude(String(saved.longitude));
        void loadOvation(saved);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gespeicherter Standort konnte nicht geladen werden.");
    }
  }, [loadOvation]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const point = {
      latitude: Number(latitude),
      longitude: Number(longitude),
    };
    try {
      saveLocation(window.localStorage, point);
      setLocation(point);
      void loadOvation(point);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Standort konnte nicht gespeichert werden.");
    }
  };

  const refresh = () => {
    if (location) void loadOvation(location);
  };

  const forecastMs = forecast ? Date.parse(forecast.forecastTime) : NaN;
  const isStale = Number.isFinite(forecastMs) && Date.now() - forecastMs > 3 * 60 * 60_000;
  const light = location && Number.isFinite(forecastMs)
    ? solarLightCondition(solarElevationDegrees(location, forecastMs))
    : null;
  const elevation = location && Number.isFinite(forecastMs)
    ? solarElevationDegrees(location, forecastMs)
    : null;
  const neighborhood = location && forecast
    ? getOvationNeighborhood(forecast, location)
    : [];
  const mapRadius = 5;
  const cosLatitude = location ? Math.max(0.2, Math.cos((location.latitude * Math.PI) / 180)) : 1;
  const mapX = (offset: number) => 180 + (offset * cosLatitude * 145) / mapRadius;
  const mapY = (offset: number) => 112 - (offset * 92) / mapRadius;

  return (
    <section id="lokal" role="tabpanel" aria-labelledby="tab-lokal">
      <div className="section-head">
        <div>
          <h2>OVATION für deinen Standort</h2>
          <p className="muted">
            Freiwillige Koordinateneingabe; kein Browser-Standortzugriff. Die lokale Anzeige kommt
            direkt aus NOAA OVATION und ist unabhängig von der Substurm-Wahrscheinlichkeit.
          </p>
        </div>
        <button type="button" onClick={refresh} disabled={!location || loading}>
          {loading ? "Lädt …" : "OVATION aktualisieren"}
        </button>
      </div>

      <div className="two-col">
        <div className="card">
          <h3>Standort festlegen</h3>
          <form className="location-form" onSubmit={submit}>
            <label>
              Breitengrad (−90 bis 90)
              <input
                type="number"
                min="-90"
                max="90"
                step="any"
                required
                value={latitude}
                onChange={(event) => setLatitude(event.target.value)}
              />
            </label>
            <label>
              Längengrad (−180 bis 180)
              <input
                type="number"
                min="-180"
                max="180"
                step="any"
                required
                value={longitude}
                onChange={(event) => setLongitude(event.target.value)}
              />
            </label>
            <button type="submit">Standort lokal speichern</button>
          </form>
          <p className="muted">
            Der Standort wird ausschließlich in diesem Browser gespeichert. Für einen groben
            Blick auf das Wetter bitte nahe Koordinaten eingeben; OVATION nutzt ein Raster von
            etwa 1°.
          </p>
        </div>

        <div className="card">
          <h3>Prognose am nächsten Rasterpunkt</h3>
          {error ? <div className="alert error">{error}</div> : null}
          {!location ? (
            <p className="muted">Bitte Koordinaten eingeben, um OVATION abzurufen.</p>
          ) : loading && !forecast ? (
            <p className="muted">NOAA-OVATION-Prognose wird geladen …</p>
          ) : forecast && nearby ? (
            <>
              <div className="big">
                {nearby.probability.toLocaleString("de-DE", { maximumFractionDigits: 1 })}
                <small> % OVATION</small>
              </div>
              <dl className="kv" style={{ marginTop: 10 }}>
                <dt>Nächster Rasterpunkt</dt>
                <dd>{nearby.distanceDegrees.toLocaleString("de-DE", { maximumFractionDigits: 2 })}° entfernt</dd>
                <dt>Prognosezeit</dt>
                <dd>{fmtTime(forecast.forecastTime)}</dd>
                <dt>Beobachtungszeit</dt>
                <dd>{fmtTime(forecast.observationTime)}</dd>
                <dt>Sonnenlicht bei Prognosezeit</dt>
                <dd>{light} · Sonnenhöhe {elevation?.toLocaleString("de-DE", { maximumFractionDigits: 1 })}°</dd>
              </dl>
              {isStale ? (
                <div className="alert warn">Die OVATION-Prognose ist älter als drei Stunden.</div>
              ) : null}
              <div className="local-map">
                <h3>OVATION-Raster in der Umgebung</h3>
                <svg
                  viewBox="0 0 360 230"
                  role="img"
                  aria-label="Geografischer OVATION-Ausschnitt um den gespeicherten Standort"
                >
                  <rect x="35" y="20" width="290" height="184" className="local-map-frame" />
                  <line x1="180" y1="20" x2="180" y2="204" className="local-map-grid" />
                  <line x1="35" y1="112" x2="325" y2="112" className="local-map-grid" />
                  {neighborhood.map((cell, index) => (
                    <circle
                      key={`${cell.longitudeOffset}-${cell.latitudeOffset}-${index}`}
                      cx={mapX(cell.longitudeOffset)}
                      cy={mapY(cell.latitudeOffset)}
                      r={Math.max(3, Math.min(7, 3 + cell.probability / 25))}
                      fill="var(--accent)"
                      opacity={cell.probability === 0 ? 0.16 : Math.min(0.95, 0.35 + cell.probability / 100)}
                    >
                      <title>
                        {cell.probability.toLocaleString("de-DE", { maximumFractionDigits: 1 })} % ·
                        {cell.distanceDegrees.toLocaleString("de-DE", { maximumFractionDigits: 1 })}°
                      </title>
                    </circle>
                  ))}
                  <path
                    d="M174 112h12M180 106v12"
                    stroke="var(--bad)"
                    strokeWidth="2"
                  />
                  <text x="180" y="220" textAnchor="middle" className="local-map-label">
                    Ost–West (lokale Skala)
                  </text>
                  <text x="12" y="112" textAnchor="middle" className="local-map-label" transform="rotate(-90 12 112)">
                    Nord–Süd ±5°
                  </text>
                </svg>
                <p className="muted">
                  Rasterzellen sind NOAA-OVATION-Wahrscheinlichkeiten; das Kreuz markiert den
                  Standort. Schematische geografische Darstellung ohne Küstenlinien.
                </p>
              </div>
            </>
          ) : forecast ? (
            <p className="muted">Kein OVATION-Rasterpunkt liegt nah genug an diesem Standort.</p>
          ) : (
            <p className="muted">Noch keine OVATION-Daten geladen.</p>
          )}
          <p className="muted" style={{ marginTop: 12 }}>
            OVATION-Wahrscheinlichkeit ist keine Garantie für Sichtbarkeit. Wolken, Dämmerung,
            Lichtverschmutzung und lokale Bedingungen werden nicht erfasst. Der Sonnenstand ist
            eine Näherung; nutze offizielle Warnungen und Wetterdaten für Entscheidungen.
          </p>
        </div>
      </div>
    </section>
  );
}
