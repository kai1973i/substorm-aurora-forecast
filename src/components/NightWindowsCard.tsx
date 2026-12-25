"use client";

import { useMemo } from "react";
import type { LocalConditionsState } from "@/components/useLocalConditions";
import {
  NIGHT_WINDOW_CLOUD_MAX_PCT,
  NIGHT_WINDOW_HORIZON_HOURS,
  NIGHT_WINDOW_PRECIP_MAX_MM,
  NIGHT_WINDOW_PRECIP_PROB_MAX_PCT,
  computeNightWindows,
  type NightWindow,
  type TwilightSummary,
} from "@/lib/night-windows";

function fmtNum(value: number | null, digits = 0): string {
  if (value === null || !Number.isFinite(value)) return "–";
  const rounded = Number(value.toFixed(digits));
  const sign = rounded < 0 ? "−" : "";
  const text = Math.abs(rounded).toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${sign}${text}`;
}

function fmtSigned(value: number | null, digits = 0): string {
  if (value === null || !Number.isFinite(value)) return "–";
  const rounded = Number(value.toFixed(digits));
  const sign = rounded < 0 ? "−" : rounded > 0 ? "+" : "";
  return `${sign}${fmtNum(Math.abs(rounded), digits)}°`;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function utcClock(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

function utcDayStart(ms: number): number {
  return Math.floor(ms / 86_400_000) * 86_400_000;
}

function dayLabel(ms: number, nowMs: number): string {
  const diffDays = Math.round((utcDayStart(ms) - utcDayStart(nowMs)) / 86_400_000);
  if (diffDays === 0) return "Heute";
  if (diffDays === 1) return "Morgen";
  const d = new Date(ms);
  return `${pad2(d.getUTCDate())}.${pad2(d.getUTCMonth() + 1)}.`;
}

function fmtMoment(ms: number, nowMs: number): string {
  return `${dayLabel(ms, nowMs)} ${utcClock(ms)} UTC`;
}

function fmtWindowRange(window: NightWindow, nowMs: number): string {
  const startLabel = dayLabel(window.startMs, nowMs);
  const endLabel = dayLabel(window.endMs - 60_000, nowMs);
  if (window.startsNow) {
    return endLabel === startLabel
      ? `Jetzt bis ${utcClock(window.endMs)} UTC`
      : `Jetzt bis ${endLabel} ${utcClock(window.endMs)} UTC`;
  }
  if (startLabel === endLabel) {
    return `${startLabel} ${utcClock(window.startMs)}–${utcClock(window.endMs)} UTC`;
  }
  return `${startLabel} ${utcClock(window.startMs)} – ${endLabel} ${utcClock(window.endMs)} UTC`;
}

function fmtHours(hours: number): string {
  const rounded = Math.round(hours * 10) / 10;
  const digits = Number.isInteger(rounded) ? 0 : 1;
  return `${fmtNum(rounded, digits)} h`;
}

function twilightLines(twilight: TwilightSummary, nowMs: number): { title: string; lines: string[] } {
  if (twilight.state === "always_dark") {
    return {
      title: "Durchgehend astronomisch dunkel",
      lines: ["Sonne bleibt unter −18°."],
    };
  }
  if (twilight.state === "never_dark") {
    return {
      title: "In 48 h nicht astronomisch dunkel",
      lines: ["Sonne bleibt über −18° (Sommernacht)."],
    };
  }
  if (twilight.darkNow) {
    return {
      title: "Jetzt astronomisch dunkel",
      lines: [
        twilight.nextDawnMs !== null
          ? `Heller ab ca. ${fmtMoment(twilight.nextDawnMs, nowMs)}`
          : "Bleibt in 48 h dunkel.",
      ],
    };
  }
  return {
    title: "Jetzt nicht dunkel genug",
    lines: [
      twilight.nextDuskMs !== null
        ? `Dunkel ab ca. ${fmtMoment(twilight.nextDuskMs, nowMs)}`
        : "Wird in 48 h nicht dunkel.",
      twilight.nextDuskMs !== null && twilight.nextDawnMs !== null
        ? `Hell wieder ab ca. ${fmtMoment(twilight.nextDawnMs, nowMs)}`
        : "",
    ].filter(Boolean),
  };
}

/**
 * Photography windows: next clear, astronomically dark gaps in the next 48 hours from
 * hourly Open-Meteo data, with moon phase/height, twilight, feels-like temperature,
 * wind and rain. Pure approximation; missing hourly data never counts as clear.
 */
export default function NightWindowsCard({ conditions }: { conditions: LocalConditionsState }) {
  const { lat, lon, valid, nowMs, weatherHourly, cloudError, cloudLoading, cloud } = conditions;
  const result = useMemo(
    () => (valid ? computeNightWindows({ lat, lon, nowMs, hourly: weatherHourly }) : null),
    [valid, lat, lon, nowMs, weatherHourly],
  );

  const moon = result?.moon ?? null;
  const twilight = result?.twilight ?? null;

  return (
    <article
      className="card night-windows-card"
      id="fotografie-fenster"
      aria-label="Wolken- und Dunkelheitsfenster für Fotografie"
      data-night-windows
      data-night-windows-count={result?.totalWindows ?? 0}
    >
      <div className="section-head" style={{ marginBottom: 4 }}>
        <div>
          <div className="card-label">Fotografie vor Ort</div>
          <h3>Wolken- und Dunkelheitsfenster</h3>
        </div>
        <span className="muted">Nächste {NIGHT_WINDOW_HORIZON_HOURS} Stunden · Näherung</span>
      </div>

      {!valid ? (
        <div className="alert warn">Bitte gültige Koordinaten eingeben, um Fenster zu berechnen.</div>
      ) : cloudLoading && weatherHourly.length === 0 ? (
        <p className="muted">Stundendaten werden geladen …</p>
      ) : !result ? (
        <p className="muted">Fenster können für diesen Ort gerade nicht berechnet werden.</p>
      ) : (
        <>
          <div className="window-facts">
            <div className="window-fact">
              <div className="card-label">Jetzt vor Ort</div>
              <ul className="window-fact-list">
                <li>
                  <span>Gefühlt</span>
                  <strong>
                    {conditions.apparentTempC === null
                      ? "–"
                      : `${fmtNum(conditions.apparentTempC, 0)} °C`}
                  </strong>
                </li>
                <li>
                  <span>Wind</span>
                  <strong>
                    {conditions.windKmh === null ? "–" : `${fmtNum(conditions.windKmh, 0)} km/h`}
                  </strong>
                </li>
                <li>
                  <span>Regen jetzt</span>
                  <strong>
                    {conditions.precipMm === null
                      ? "–"
                      : `${fmtNum(conditions.precipMm, 1)} mm/h`}
                  </strong>
                </li>
                <li>
                  <span>Wolken jetzt</span>
                  <strong>{cloud === null ? "–" : `${fmtNum(cloud, 0)} %`}</strong>
                </li>
              </ul>
            </div>

            <div className="window-fact" data-night-moon>
              <div className="card-label">Mond</div>
              {moon ? (
                <ul className="window-fact-list">
                  <li>
                    <span>Phase</span>
                    <strong>{moon.phaseName}</strong>
                  </li>
                  <li>
                    <span>Beleuchtet</span>
                    <strong>{fmtNum(moon.illumination * 100, 0)} %</strong>
                  </li>
                  <li>
                    <span>Mondhöhe</span>
                    <strong>
                      {fmtSigned(moon.altitudeDeg, 0)}{" "}
                      {moon.altitudeDeg > 0 ? "über dem Horizont" : "unter dem Horizont"}
                    </strong>
                  </li>
                </ul>
              ) : (
                <p className="muted">Nicht verfügbar.</p>
              )}
            </div>

            <div className="window-fact" data-night-twilight>
              <div className="card-label">Astronomische Dämmerung</div>
              {twilight ? (
                (() => {
                  const info = twilightLines(twilight, nowMs);
                  return (
                    <>
                      <strong className="window-fact-title">{info.title}</strong>
                      <ul className="window-fact-lines">
                        {info.lines.map((line) => (
                          <li key={line}>{line}</li>
                        ))}
                        <li className="muted">Sonne jetzt: {fmtSigned(twilight.sunAltNowDeg, 0)}</li>
                      </ul>
                    </>
                  );
                })()
              ) : (
                <p className="muted">Nicht verfügbar.</p>
              )}
            </div>
          </div>

          <h4 className="night-window-heading">Nächste klare, dunkle Lücken</h4>

          {!result.hasHourlyData ? (
            <div className="alert warn">
              {cloudError
                ? `Open-Meteo-Stundendaten nicht verfügbar (${cloudError}). Fenster können nicht berechnet werden.`
                : "Open-Meteo liefert gerade keine Stundendaten. Fenster können nicht berechnet werden."}
            </div>
          ) : result.windows.length === 0 ? (
            <div className="alert" data-night-windows-empty>
              {twilight?.state === "never_dark" ? (
                <>
                  In den nächsten {NIGHT_WINDOW_HORIZON_HOURS} Stunden wird es an diesem Ort nicht
                  astronomisch dunkel (Sonne bleibt über −18°). Deshalb gibt es keine dunklen
                  Fotografie-Fenster.
                </>
              ) : (
                <>
                  Keine klare, dunkle Lücke in den nächsten {NIGHT_WINDOW_HORIZON_HOURS} Stunden.
                  {result.darkHours > 0 ? (
                    <>
                      {" "}
                      Astronomisch dunkel: {fmtHours(result.darkHours)}; davon zu bewölkt:{" "}
                      {fmtHours(result.cloudyDarkHours)}
                      {result.rainDarkHours > 0
                        ? `, Regen: ${fmtHours(result.rainDarkHours)}`
                        : ""}
                      {result.missingDarkHours > 0
                        ? `, unvollständige Daten: ${fmtHours(result.missingDarkHours)}`
                        : ""}
                      .
                    </>
                  ) : (
                    " In den nächsten 48 Stunden gibt es keine astronomisch dunkle Stunde."
                  )}
                </>
              )}
            </div>
          ) : (
            <>
              <ol className="night-window-list">
                {result.windows.map((window) => (
                  <li
                    className="night-window"
                    key={`${window.startMs}-${window.endMs}`}
                    data-night-window
                  >
                    <div className="night-window-head">
                      <strong className="night-window-time">
                        {fmtWindowRange(window, nowMs)}
                      </strong>
                      <span className="chip ok">{fmtHours(window.hours)}</span>
                    </div>
                    <p className="night-window-line">
                      Wolken {fmtNum(window.minCloudPct, 0)}–{fmtNum(window.maxCloudPct, 0)} % ·
                      Regen bis {fmtNum(window.maxPrecipMm, 1)} mm/h · Regenrisiko bis{" "}
                      {fmtNum(window.maxPrecipProbPct, 0)} %
                    </p>
                    <p className="night-window-line">
                      Gefühlt {fmtSigned(window.minApparentTempC, 0)}
                      {window.maxApparentTempC !== null &&
                      window.minApparentTempC !== null &&
                      Math.round(window.maxApparentTempC) !== Math.round(window.minApparentTempC)
                        ? ` bis ${fmtSigned(window.maxApparentTempC, 0)}`
                        : ""}{" "}
                      · Wind bis {fmtNum(window.maxWindKmh, 0)} km/h
                    </p>
                    <p className="night-window-line night-window-moon">
                      Mond {fmtNum(window.moonIllumination === null ? null : window.moonIllumination * 100, 0)} %
                      bescheint · Höhe {fmtSigned(window.moonAltMidDeg, 0)}{" "}
                      {window.moonAltMidDeg !== null && window.moonAltMidDeg > 0
                        ? "über dem Horizont"
                        : "unter dem Horizont"}
                      {window.moonStirs
                        ? " – hell, stört die Aufnahme"
                        : window.moonAltMidDeg !== null && window.moonAltMidDeg > 0
                          ? " – etwas Mondlicht"
                          : ""}
                    </p>
                  </li>
                ))}
              </ol>
              {result.totalWindows > result.windows.length ? (
                <p className="muted">
                  Noch {result.totalWindows - result.windows.length} weitere Lücken in den
                  nächsten {NIGHT_WINDOW_HORIZON_HOURS} Stunden.
                </p>
              ) : null}
            </>
          )}

          <p className="muted night-window-note">
            Kriterien: Sonne unter −18° (astronomische Dämmerung), Bewölkung höchstens{" "}
            {NIGHT_WINDOW_CLOUD_MAX_PCT} %, Regen höchstens {fmtNum(NIGHT_WINDOW_PRECIP_MAX_MM, 1)}{" "}
            mm/h und Regenrisiko höchstens {NIGHT_WINDOW_PRECIP_PROB_MAX_PCT} %. Stundengitter von
            Open-Meteo (UTC), Dämmerung und Mond als Näherung; Anfangs- und Endzeiten auf Stunden
            gerundet. Mondlicht schließt kein Fenster aus, wird aber genannt. Keine Sichtgarantie;
            Wolkenlücken können lokal abweichen.
          </p>
        </>
      )}
    </article>
  );
}
