"use client";

import type { LiveForecast } from "@/lib/live";
import {
  QUICK_CLOUD_BLOCK_PCT,
  cloudStateFromWeather,
  type QuickStatus as QuickStatusResult,
  type TrendDirection,
} from "@/lib/outdoor-status";
import {
  observerAlertPhase,
  type ObserverAlertState,
} from "@/lib/observer-alert";
import type { LocalConditionsState } from "@/components/useLocalConditions";

interface QuickStatusProps {
  live: LiveForecast;
  status: QuickStatusResult;
  nowMs: number;
  local: LocalConditionsState;
  alertState: ObserverAlertState;
  onToggleAlert: () => void;
  onEditLocation: () => void;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function fmtNum(value: number, digits = 1): string {
  if (!Number.isFinite(value)) return "–";
  return value.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function fmtSigned(value: number, digits = 1): string {
  const rounded = Number(value.toFixed(digits));
  const sign = rounded < 0 ? "−" : rounded > 0 ? "+" : "";
  return `${sign}${fmtNum(Math.abs(rounded), digits)}`;
}

function fmtClock(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "–";
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())} UTC`;
}

function fmtCoord(value: number, axis: "lat" | "lon"): string {
  const abs = fmtNum(Math.abs(value), 2);
  if (axis === "lat") return `${abs}° ${value < 0 ? "S" : "N"}`;
  return `${abs}° ${value < 0 ? "W" : "O"}`;
}

function ageText(minutes: number | null): string {
  if (minutes === null) return "";
  if (minutes <= 0) return "gerade eben";
  if (minutes === 1) return "vor 1 min";
  return `vor ${minutes} min`;
}

function trendTitle(trend: TrendDirection | null): string {
  if (trend === "rising") return "steigend";
  if (trend === "falling") return "fallend";
  if (trend === "steady") return "stabil";
  return "–";
}

/**
 * Outdoor quick status at the top of the Live overview. Summarizes the 60-minute
 * probability, alarm state, trend, darkness and cloud cover for the selected place.
 * Adds no new forecast. Also offers saved-place switching and the local observation
 * alert (tone + vibration when alarm, darkness and usable clouds align).
 */
export default function QuickStatus({
  live,
  status,
  nowMs,
  local,
  alertState,
  onToggleAlert,
  onEditLocation,
}: QuickStatusProps) {
  const probability = live.probability?.probability ?? null;
  const trendPp = live.probabilityTrend?.deltaPp ?? null;
  const magMs = Date.parse(live.source.magLatest);
  const dataAgeMinutes = Number.isFinite(magMs)
    ? Math.max(0, Math.floor((nowMs - magMs) / 60_000))
    : null;
  const cloudState = cloudStateFromWeather(local);
  const sunAlt = local.valid && local.result ? local.result.sunAlt : null;
  const alertPhase = observerAlertPhase(alertState);

  const alarmSub =
    status.alarm === null
      ? probability !== null
        ? "Daten veraltet"
        : "keine Aussage"
      : status.alarm
        ? `Alarm aktiv · Schwelle ${fmtNum(status.effectiveThreshold * 100, 0)} %`
        : `unter Schwelle ${fmtNum(status.effectiveThreshold * 100, 0)} %`;

  const trendSub =
    trendPp !== null && status.trend !== null
      ? `${fmtSigned(trendPp, 1)} %-Punkte seit 1 h`
      : "kein Vergleichswert";

  const darkTitle = status.isDark === null ? "–" : status.isDark ? "dunkel" : "zu hell";
  const darkSub =
    sunAlt !== null
      ? `Sonne ${fmtSigned(sunAlt, 0)}° (Grenze −6°)`
      : local.valid
        ? "wird berechnet"
        : "Standort fehlt";

  const cloudTitle =
    cloudState === "ok" && local.cloud !== null
      ? `${fmtNum(local.cloud, 0)} %`
      : cloudState === "loading"
        ? "lädt …"
        : cloudState === "error"
          ? "nicht verfügbar"
          : "–";
  const cloudSub =
    cloudState === "ok" && local.cloud !== null
      ? local.cloud >= QUICK_CLOUD_BLOCK_PCT
        ? "stark bewölkt"
        : "nicht stark bewölkt"
      : cloudState === "loading"
        ? "Open-Meteo"
        : cloudState === "error"
          ? "Open-Meteo"
          : "Standort fehlt";

  const probabilityText =
    probability !== null ? `${fmtNum(probability * 100, 1)} %` : "–";
  const locationText = local.valid
    ? `${fmtCoord(local.lat, "lat")}, ${fmtCoord(local.lon, "lon")}`
    : "kein gültiger Standort";
  const age = ageText(dataAgeMinutes);

  const alertOn = alertState.armed;
  const triggeredIso =
    alertState.lastTriggeredAtMs !== null
      ? new Date(alertState.lastTriggeredAtMs).toISOString()
      : null;

  return (
    <section
      className={`card quick-status quick-status-${status.verdict}`}
      id="schnellstatus"
      aria-labelledby="quick-status-title"
      data-quick-status
      data-quick-verdict={status.verdict}
      data-quick-alarm={status.alarm === null ? "unknown" : status.alarm ? "active" : "below"}
      data-quick-probability={probability === null ? "" : String(probability)}
      data-quick-trend={status.trend ?? ""}
      data-quick-dark={status.isDark === null ? "unknown" : status.isDark ? "yes" : "no"}
      data-quick-cloud={cloudState}
    >
      <div className="quick-head">
        <div>
          <p className="card-label">Schnellstatus · 60 Minuten</p>
          <h2 id="quick-status-title">Jetzt beobachten?</h2>
        </div>
        <span className="quick-time">
          Stand {fmtClock(live.source.magLatest)}
          {age ? (
            <span
              className={`quick-age${dataAgeMinutes !== null && dataAgeMinutes > 15 ? " quick-age-warn" : ""}`}
            >
              {age}
            </span>
          ) : null}
        </span>
      </div>

      <div className="quick-verdict" role="status" aria-live="polite" aria-atomic="true">
        <div className="quick-verdict-title">
          <span className={`quick-dot quick-dot-${status.verdict}`} aria-hidden="true" />
          <span>{status.title}</span>
        </div>
        <p className="quick-reason">{status.reason}</p>
      </div>

      <dl className="quick-facts">
        <div className="quick-fact">
          <dt>Wahrscheinlichkeit 60 min</dt>
          <dd>
            <strong className="quick-fact-value">{probabilityText}</strong>
            <span className={`quick-fact-sub${status.alarm ? " quick-fact-alarm" : ""}`}>
              {alarmSub}
            </span>
          </dd>
        </div>
        <div className="quick-fact">
          <dt>Tendenz (1 h)</dt>
          <dd>
            <strong className="quick-fact-value">{trendTitle(status.trend)}</strong>
            <span className="quick-fact-sub">{trendSub}</span>
          </dd>
        </div>
        <div className="quick-fact">
          <dt>Dunkelheit</dt>
          <dd>
            <strong
              className={`quick-fact-value${status.isDark === false ? " quick-fact-warn" : ""}`}
            >
              {darkTitle}
            </strong>
            <span className="quick-fact-sub">{darkSub}</span>
          </dd>
        </div>
        <div className="quick-fact">
          <dt>Wolken</dt>
          <dd>
            <strong
              className={`quick-fact-value${status.cloudHeavy ? " quick-fact-warn" : ""}`}
            >
              {cloudTitle}
            </strong>
            <span className="quick-fact-sub">{cloudSub}</span>
          </dd>
        </div>
      </dl>

      <div className="quick-foot">
        {local.valid ? (
          <p className="quick-loc">
            Dunkelheit und Wolken für <strong>{locationText}</strong>.
          </p>
        ) : (
          <p className="quick-loc">
            <strong>Kein gültiger Standort.</strong> Bitte Koordinaten unten eingeben oder GPS
            nutzen.
          </p>
        )}
        <div className="quick-actions">
          <button
            type="button"
            className="quick-locate"
            onClick={local.locate}
            disabled={local.geoLoading}
          >
            <span className="quick-label-long">
              {local.geoLoading ? "Standort wird gesucht …" : "Meinen Standort verwenden"}
            </span>
            <span className="quick-label-short">
              {local.geoLoading ? "Suche …" : "Mein Standort"}
            </span>
          </button>
          <button type="button" className="quick-edit" onClick={onEditLocation}>
            Standort ändern
          </button>
        </div>
      </div>

      {local.places.length > 0 ? (
        <div className="quick-places" role="group" aria-label="Gespeicherte Orte">
          <span className="quick-places-label">Gespeicherte Orte</span>
          <div className="quick-places-list">
            {local.places.map((place) => {
              const active = local.activePlaceId === place.id;
              return (
                <button
                  key={place.id}
                  type="button"
                  className={`quick-place${active ? " active" : ""}`}
                  aria-pressed={active}
                  onClick={() => local.selectPlace(place.id)}
                  data-place-quick={place.name}
                >
                  {place.name}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="quick-alert" data-observe-alert data-observe-alert-phase={alertPhase}>
        <button
          type="button"
          className="quick-alert-btn"
          aria-pressed={alertOn}
          onClick={onToggleAlert}
          data-observe-alert-toggle
        >
          <span className="outdoor-indicator" aria-hidden="true" />
          <span className="quick-label-long">
            {alertOn ? "Beobachtungsalarm ausschalten" : "Beobachtungsalarm einschalten"}
          </span>
          <span className="quick-label-short">{alertOn ? "Alarm aus" : "Alarm an"}</span>
        </button>
        <div className="quick-alert-text">
          {alertPhase === "triggered" && triggeredIso !== null ? (
            <p className="quick-alert-msg quick-alert-msg-on" role="alert" data-observe-alert-message>
              <strong>Ausgelöst um {fmtClock(triggeredIso)}:</strong> Alarm aktiv, dunkel und nicht
              stark bewölkt. Jetzt lohnt ein Blick nach draußen.
            </p>
          ) : alertPhase === "armed" ? (
            <p className="quick-alert-msg" data-observe-alert-message>
              Scharf: wartet auf Alarm, Dunkelheit und freie Sicht. Ton und Vibration, sobald alles
              zusammenkommt. Gilt nur bei offenem Tab.
            </p>
          ) : (
            <p className="quick-alert-msg muted" data-observe-alert-message>
              Optional: Ton und Vibration, sobald Alarm, Dunkelheit und freie Sicht zusammenkommen.
              Gilt nur bei offenem Tab, nicht in der geschlossenen App.
            </p>
          )}
        </div>
      </div>

      {local.geoError ? (
        <p className="quick-geo-error" role="alert">
          {local.geoError}
        </p>
      ) : null}
      <p className="quick-note">
        Nur ein Hinweis, kein Warndienst. Hauptmodell: 60-Minuten-Modell 3.0.0, Schwelle{" "}
        {fmtNum(status.effectiveThreshold * 100, 0)} %. Tendenz = Vergleich mit dem Modellwert
        auf Daten von vor 60 Minuten. Wolken: Open-Meteo.
      </p>
    </section>
  );
}
