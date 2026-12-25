"use client";

import type { LiveForecast } from "@/lib/live";
import {
  QUICK_CLOUD_BLOCK_PCT,
  cloudStateFromWeather,
  type QuickStatus as QuickStatusResult,
  type TrendDirection,
} from "@/lib/outdoor-status";
import type { ObserverAlertApi } from "@/components/useObserverAlert";
import type { LocalConditionsState } from "@/components/useLocalConditions";
import { formatOvalReachCompact } from "@/lib/oval-threshold";
import {
  BZ_PREWARNING_BZ_SOUTH_NT,
  BZ_PREWARNING_SPEED_KM_S,
  formatBzPreWarningReason,
} from "@/lib/bz-prewarning";
import {
  NIGHT_WINDOW_HORIZON_HOURS,
  firstClearDarkGap,
  formatNightDayLabel,
  formatNightWindowRange,
  formatUtcClock,
  formatWindowHours,
} from "@/lib/night-windows";

interface QuickStatusProps {
  live: LiveForecast;
  status: QuickStatusResult;
  nowMs: number;
  local: LocalConditionsState;
  alert: ObserverAlertApi;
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
  alert,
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
  const alertPhase = alert.phase;
  const ovalPosition = local.valid ? local.ovalPosition : null;
  const nextGap = firstClearDarkGap(local.nightWindows);

  let gapTitle = "–";
  let gapDetail = "";
  if (!local.valid) {
    gapDetail = "Standort fehlt.";
  } else if (nextGap.state === "no_data") {
    if (local.cloudLoading) {
      gapTitle = "lädt …";
      gapDetail = "Stundendaten werden geladen.";
    } else if (local.cloudError) {
      gapTitle = "nicht verfügbar";
      gapDetail = "Stundendaten von Open-Meteo fehlen.";
    } else {
      gapTitle = "nicht verfügbar";
      gapDetail = "Keine Stundendaten vorhanden.";
    }
  } else if (nextGap.window) {
    gapTitle = formatNightWindowRange(nextGap.window, nowMs);
    gapDetail =
      nextGap.state === "now"
        ? `Noch ${formatWindowHours(nextGap.window.hours)} laut Stundenprognose.`
        : `${formatWindowHours(nextGap.window.hours)} · Sonne unter −18°, Wolken ≤ 50 %, trocken (Prognose).`;
  } else if (nextGap.state === "never_dark") {
    gapTitle = "In 48 h nicht dunkel";
    gapDetail = "Die Sonne bleibt über −18° (Sommernacht).";
  } else {
    gapTitle = "Keine klare Lücke in 48 h";
    const twilight = local.nightWindows?.twilight;
    if (twilight && !twilight.darkNow && twilight.nextDuskMs !== null) {
      gapDetail = `Dunkel ab ${formatNightDayLabel(twilight.nextDuskMs, nowMs)} ${formatUtcClock(twilight.nextDuskMs)} UTC, aber keine klare Lücke.`;
    } else {
      gapDetail = "Wolken, Regen oder fehlende Daten verhindern eine klare Lücke.";
    }
  }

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

  const alertOn = alert.state.armed;
  const triggeredIso =
    alert.state.lastTriggeredAtMs !== null
      ? new Date(alert.state.lastTriggeredAtMs).toISOString()
      : null;
  const preWarningOn = alert.preWarningState.armed;
  const preTriggeredIso =
    alert.preWarningState.lastTriggeredAtMs !== null
      ? new Date(alert.preWarningState.lastTriggeredAtMs).toISOString()
      : null;
  const preReason = formatBzPreWarningReason(alert.preWarningState);
  const bzLimit = `−${fmtNum(Math.abs(BZ_PREWARNING_BZ_SOUTH_NT), 0)} nT`;
  const speedLimit = `${fmtNum(BZ_PREWARNING_SPEED_KM_S, 0)} km/s`;
  const notifyUnavailable =
    alert.notifyPermission === "unsupported" || alert.notifyPermission === "denied";
  const notifyLabel =
    alert.notifyPermission === "unsupported"
      ? "Systemhinweis nicht verfügbar"
      : alert.notifyPermission === "denied"
        ? "Systemhinweis blockiert"
        : alert.notifyEnabled
          ? "Systemhinweis an"
          : "Systemhinweis";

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
      data-bz-prewarning-phase={alert.preWarningPhase}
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

      <div className="quick-local">
        <div
          className={`quick-local-item quick-oval-${ovalPosition?.zone ?? "unavailable"}`}
          data-quick-oval={ovalPosition?.zone ?? "unavailable"}
        >
          <span className="card-label">Lage zum Oval</span>
          <strong className="quick-local-title" data-quick-oval-title>
            {ovalPosition?.headline ?? "Keine Oval-Lage verfügbar"}
          </strong>
          <span className="quick-local-detail">
            {ovalPosition?.detail ?? "Standort oder Ovalgrenzen fehlen gerade."}
          </span>
          {local.ovalReach ? (
            <span className="quick-local-detail quick-oval-reach" data-quick-oval-reach>
              {formatOvalReachCompact(local.ovalReach)}
            </span>
          ) : null}
        </div>
        <div className="quick-local-item" data-quick-next-gap={nextGap.state}>
          <span className="card-label">
            Nächste klare, dunkle Lücke ({NIGHT_WINDOW_HORIZON_HOURS} h)
          </span>
          <strong className="quick-local-title" data-quick-next-gap-title>
            {gapTitle}
          </strong>
          <span className="quick-local-detail">{gapDetail}</span>
        </div>
      </div>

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

      <div
        className="quick-alert"
        data-observe-alert
        data-observe-alert-phase={alertPhase}
        data-observe-alert-system={alert.notifyEnabled ? "on" : "off"}
        data-bz-prewarning-container
      >
        <div className="quick-alert-main">
          <button
            type="button"
            className="quick-alert-btn"
            aria-pressed={alertOn}
            onClick={alert.toggle}
            data-observe-alert-toggle
          >
            <span className="outdoor-indicator" aria-hidden="true" />
            <span className="quick-label-long">
              {alertOn ? "Beobachtungsalarm ausschalten" : "Beobachtungsalarm einschalten"}
            </span>
            <span className="quick-label-short">{alertOn ? "Alarm aus" : "Alarm an"}</span>
          </button>
          <div className="quick-alert-tools">
            <button
              type="button"
              className={`quick-alert-tool${preWarningOn ? " active" : ""}`}
              aria-pressed={preWarningOn}
              onClick={alert.togglePreWarning}
              title={`Unabhängig vom Beobachtungsalarm: einmalige Vorwarnung, wenn Bz auf ${bzLimit} oder tiefer fällt (GSM) oder der Sonnenwind ${speedLimit} oder mehr erreicht; nur bei geöffnetem, sichtbarem Tab`}
              data-bz-prewarning-toggle
            >
              {preWarningOn ? "Bz-Vorwarnung an" : "Bz-Vorwarnung"}
            </button>
            <button
              type="button"
              className="quick-alert-tool"
              onClick={alert.test}
              data-observe-alert-test
            >
              Alarm testen
            </button>
            <button
              type="button"
              className={`quick-alert-tool${alert.notifyEnabled ? " active" : ""}`}
              aria-pressed={alert.notifyEnabled}
              onClick={alert.toggleNotify}
              disabled={notifyUnavailable}
              title={
                alert.notifyPermission === "denied"
                  ? "Systemhinweise sind im Browser blockiert. Bitte in den Seiteneinstellungen erlauben."
                  : alert.notifyPermission === "unsupported"
                    ? "Dieser Browser unterstützt keine Systemhinweise."
                    : "Zusätzlicher Hinweis des Systems, solange die Seite geöffnet ist"
              }
              data-observe-alert-notify
            >
              {notifyLabel}
            </button>
          </div>
        </div>
        <div className="quick-alert-text">
          {alertPhase === "triggered" && triggeredIso !== null ? (
            <p className="quick-alert-msg quick-alert-msg-on" role="alert" data-observe-alert-message>
              <strong>Ausgelöst um {fmtClock(triggeredIso)}:</strong> Alarm aktiv, dunkel und nicht
              stark bewölkt. Jetzt lohnt ein Blick nach draußen.
            </p>
          ) : alertPhase === "armed" ? (
            <p className="quick-alert-msg" data-observe-alert-message>
              Scharf: wartet auf Alarm, Dunkelheit und freie Sicht. Ton und Vibration, sobald alles
              zusammenkommt. Gilt nur bei geöffnetem, sichtbarem Tab
              {alert.notifyEnabled ? "; zusätzlich als Systemhinweis" : ""}.
            </p>
          ) : (
            <p className="quick-alert-msg muted" data-observe-alert-message>
              Optional: Ton und Vibration, sobald Alarm, Dunkelheit und freie Sicht zusammenkommen.
              Gilt nur bei geöffnetem, sichtbarem Tab, nicht in der geschlossenen App.
              {alert.notifyEnabled ? " Systemhinweis ist eingeschaltet." : ""}
            </p>
          )}
          {alert.testMessage ? (
            <p className="quick-alert-msg" role="status" data-observe-alert-test-message>
              {alert.testMessage}
            </p>
          ) : null}
          {alert.notifyError ? (
            <p className="quick-alert-msg quick-alert-msg-on" role="alert" data-observe-alert-notify-error>
              {alert.notifyError}
            </p>
          ) : null}
          <div
            className="quick-prewarning"
            data-bz-prewarning
            data-bz-prewarning-phase={alert.preWarningPhase}
          >
            {alert.preWarningPhase === "triggered" && preTriggeredIso !== null ? (
              <p
                className="quick-alert-msg quick-alert-msg-prewarn"
                role="alert"
                data-bz-prewarning-message
              >
                <strong>Bz-Vorwarnung um {fmtClock(preTriggeredIso)}:</strong> {preReason}.
                Aktivität kann in den nächsten Minuten steigen – jetzt lohnt ein Blick auf den
                Schnellstatus. Einmal je Episode; gilt nur bei geöffnetem Tab.
              </p>
            ) : preWarningOn ? (
              <p className="quick-alert-msg muted" data-bz-prewarning-message>
                Bz-Vorwarnung scharf: meldet einmal je Episode, wenn Bz auf {bzLimit} oder tiefer
                fällt (GSM) oder der Sonnenwind {speedLimit} oder mehr erreicht – auch bevor der
                Beobachtungsalarm auslöst. Gilt nur bei geöffnetem, sichtbarem Tab
                {alert.notifyEnabled ? "; zusätzlich als Systemhinweis" : ""}.
              </p>
            ) : (
              <p className="quick-alert-msg muted" data-bz-prewarning-message>
                Bz-Vorwarnung (optional): einmaliger früher Hinweis, wenn Bz auf {bzLimit} oder
                tiefer fällt (GSM) oder der Sonnenwind {speedLimit} oder mehr erreicht –
                unabhängig vom Beobachtungsalarm. Nur bei geöffnetem, sichtbarem Tab; erhöhte
                Fehlalarmgefahr, kein Warndienst.
              </p>
            )}
          </div>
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
        auf Daten von vor 60 Minuten. Wolken und Lücken: Open-Meteo. Oval-Lage: CGM-Näherung;
        unter 20° N und auf der Südhalbkugel Dipol-Fallback (Südhalbkugel ohne Oval-Aussage).
      </p>
    </section>
  );
}
