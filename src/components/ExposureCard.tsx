"use client";

import { useMemo, useState } from "react";
import type { LocalConditionsState } from "@/components/useLocalConditions";
import {
  SENSOR_FORMATS,
  computeAuroraExposure,
  formatIsoStart,
  formatShutterSeconds,
  getSensorFormat,
  type SensorFormatId,
} from "@/lib/aurora-exposure";
import { moonInfo } from "@/lib/local-sky";

function parseNumber(text: string): number {
  return Number(text.replace(",", "."));
}

function fmtCrop(crop: number): string {
  return crop.toLocaleString("de-DE", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

/**
 * Exposure starting points for aurora photos: NPF and 500 rule from focal
 * length, sensor size/resolution and aperture, plus ISO start values from the
 * current twilight and moon situation at the selected place. Approximation only.
 */
export default function ExposureCard({ conditions }: { conditions: LocalConditionsState }) {
  const [focalText, setFocalText] = useState("14");
  const [sensorId, setSensorId] = useState<SensorFormatId>("full-frame");
  const [megapixelsText, setMegapixelsText] = useState("24");
  const [apertureText, setApertureText] = useState("2.8");

  const { valid, lat, lon, nowMs, result: sky } = conditions;
  const sunAlt = valid && sky ? sky.sunAlt : null;

  const moon = useMemo(
    () => (valid ? moonInfo(lat, lon, nowMs) : null),
    [valid, lat, lon, nowMs],
  );

  const result = useMemo(
    () =>
      computeAuroraExposure({
        focalLengthMm: parseNumber(focalText),
        sensorId,
        megapixels: parseNumber(megapixelsText),
        aperture: parseNumber(apertureText),
        sunAltDeg: sunAlt,
        moon: moon ? { altitudeDeg: moon.altitudeDeg, illumination: moon.illumination } : null,
      }),
    [focalText, sensorId, megapixelsText, apertureText, sunAlt, moon],
  );

  const handleSensorChange = (nextId: string) => {
    const sensor = getSensorFormat(nextId);
    if (!sensor) return;
    setSensorId(sensor.id);
    setMegapixelsText(String(sensor.defaultMegapixels));
  };

  return (
    <article
      className="card exposure-card"
      id="belichtung-polarlicht"
      aria-label="Belichtungsrechner für Polarlichtfotos"
      data-exposure-calculator
    >
      <div className="section-head" style={{ marginBottom: 4 }}>
        <div>
          <div className="card-label">Fotografie vor Ort</div>
          <h3>Belichtung für Polarlichtfotos</h3>
        </div>
        <span className="muted">Näherung · Startwerte, keine Garantie</span>
      </div>
      <p className="muted">
        Berechnet aus Brennweite, Sensor, Auflösung und Blende, wie lange Sterne punktförmig
        bleiben, und ordnet die Lichtlage durch Sonne und Mond ein. Die Werte sind Startpunkte für
        die erste Aufnahme; prüfe das Ergebnis am Kameradisplay und passe ISO oder Zeit an.
      </p>

      <div className="controls exposure-controls">
        <label>
          Brennweite (mm)
          <input
            type="number"
            inputMode="decimal"
            min={1}
            max={2000}
            step={0.5}
            value={focalText}
            onChange={(e) => setFocalText(e.target.value)}
            aria-label="Brennweite in Millimetern"
            data-exposure-focal
          />
        </label>
        <label>
          Sensor
          <select
            value={sensorId}
            onChange={(e) => handleSensorChange(e.target.value)}
            aria-label="Sensorgröße"
            data-exposure-sensor
          >
            {SENSOR_FORMATS.map((sensor) => (
              <option key={sensor.id} value={sensor.id}>
                {sensor.label} ({fmtCrop(sensor.crop)}×)
              </option>
            ))}
          </select>
        </label>
        <label>
          Auflösung (MP)
          <input
            type="number"
            inputMode="decimal"
            min={1}
            max={200}
            step={1}
            value={megapixelsText}
            onChange={(e) => setMegapixelsText(e.target.value)}
            aria-label="Sensorauflösung in Megapixeln"
            data-exposure-megapixels
          />
        </label>
        <label>
          Blende (f/)
          <input
            type="number"
            inputMode="decimal"
            min={0.7}
            max={32}
            step={0.1}
            value={apertureText}
            onChange={(e) => setApertureText(e.target.value)}
            aria-label="Blende als f-Zahl"
            data-exposure-aperture
          />
        </label>
      </div>

      {!valid ? (
        <div className="alert warn" style={{ marginTop: 8 }}>
          Ohne gültigen Standort lassen sich Dämmerung und Mond nicht einordnen. Die
          Verschlusszeit wird trotzdem berechnet; für die Lichtlage Koordinaten unter „Lokale
          Sichtbarkeit“ eingeben.
        </div>
      ) : null}

      {result === null ? (
        <div className="alert warn" role="alert" data-exposure-invalid>
          Bitte gültige Werte eingeben: Brennweite 1–2000 mm, Auflösung 1–200 MP, Blende 0,7–32.
        </div>
      ) : (
        <div className="exposure-result" aria-live="polite">
          <dl className="exposure-facts">
            <div className="exposure-fact exposure-fact-main">
              <dt>Startwert Verschlusszeit</dt>
              <dd>
                <strong data-exposure-guide>ca. {formatShutterSeconds(result.guideSeconds)}</strong>
                <span>
                  {result.guideRule === "npf" ? "NPF-Regel (strenger)" : "500-Regel (strenger)"}
                </span>
              </dd>
            </div>
            <div className="exposure-fact">
              <dt>NPF-Regel</dt>
              <dd>
                <strong data-exposure-npf>ca. {formatShutterSeconds(result.npfSeconds)}</strong>
                <span>runde Sterne, mit Blende</span>
              </dd>
            </div>
            <div className="exposure-fact">
              <dt>500-Regel</dt>
              <dd>
                <strong data-exposure-rule500>
                  ca. {formatShutterSeconds(result.rule500Seconds)}
                </strong>
                <span>grober, großzügiger Wert</span>
              </dd>
            </div>
            <div className="exposure-fact">
              <dt>ISO-Startwert</dt>
              <dd>
                <strong data-exposure-iso>{formatIsoStart(result.isoLow, result.isoHigh)}</strong>
                <span>bei offener Blende</span>
              </dd>
            </div>
          </dl>

          <p
            className={`exposure-light exposure-light-${result.lightKind}`}
            data-exposure-light
            data-exposure-light-kind={result.lightKind}
          >
            <strong>{result.lightTitle}:</strong> {result.lightDetail}
          </p>
          <p className="exposure-aperture" data-exposure-aperture-note>
            {result.apertureText}
          </p>
          <p className="muted exposure-meta">
            {result.sensorLabel} ({fmtCrop(result.crop)}× Crop, {result.megapixels} MP):{" "}
            {result.focalLengthMm.toLocaleString("de-DE", { maximumFractionDigits: 1 })} mm
            Brennweite = ca.{" "}
            {result.equivalentFocalMm.toLocaleString("de-DE", {
              maximumFractionDigits: 1,
            })}{" "}
            mm Kleinbild-Äquivalent, Pixelgröße ca.{" "}
            {result.pixelPitchUm.toLocaleString("de-DE", {
              minimumFractionDigits: 1,
              maximumFractionDigits: 1,
            })}{" "}
            µm.
          </p>
          <p className="muted exposure-note">
            NPF-Regel: (35 × Blende + 30 × Pixelgröße in µm) / Brennweite in mm. 500-Regel: 500 /
            (Brennweite × Crop). Die Pixelgröße ist aus Sensorfläche und Auflösung geschätzt. Der
            kleinere Wert ist der vorsichtigere Startwert; bei sehr hellem Polarlicht, Mondlicht
            oder Dämmerung kürzer belichten. Crop-Faktoren und Sensorflächen sind gerundete
            Näherungen, besonders beim Smartphone.
          </p>
        </div>
      )}
    </article>
  );
}
