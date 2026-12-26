"use client";

import type { LocalConditionsState } from "@/components/useLocalConditions";
import type { ObserverAlertApi } from "@/components/useObserverAlert";
import { PLACES_MAX } from "@/lib/places";
import {
  BZ_PREWARNING_BZ_SOUTH_NT,
  BZ_PREWARNING_SPEED_KM_S,
  formatBzPreWarningReason,
} from "@/lib/bz-prewarning";

export interface ThresholdOption {
  threshold: number;
  hitRateEventsAl: number;
  falseAlertEpisodesPerDayAl: number;
}

interface SettingsPanelProps {
  alert: ObserverAlertApi;
  threshold: number;
  thresholdRows: readonly ThresholdOption[];
  thresholdRow: ThresholdOption | null;
  onThresholdChange: (value: number) => void;
  local: LocalConditionsState;
  onOpenLocation: () => void;
  onOpenValidation: () => void;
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

/**
 * Live settings subtab: observation alert, Bz prewarning, probability threshold and a
 * pointer to place management. State stays in the Live page above the subtabs, so
 * switching back to the overview keeps alerts armed; the warning switches and the
 * threshold are stored locally by the Live page (substorm-alert-v1).
 */
export default function SettingsPanel({
  alert,
  threshold,
  thresholdRows,
  thresholdRow,
  onThresholdChange,
  local,
  onOpenLocation,
  onOpenValidation,
}: SettingsPanelProps) {
  const alertOn = alert.state.armed;
  const alertPhase = alert.phase;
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

  const activePlace = local.activePlaceId
    ? (local.places.find((place) => place.id === local.activePlaceId) ?? null)
    : null;

  return (
    <div className="live-subpanel" id="live-panel-einstellungen" role="tabpanel" aria-labelledby="live-subtab-einstellungen">
      <div className="section-head live-section-head">
        <div>
          <h2>Einstellungen</h2>
          <p className="muted" style={{ marginBottom: 0 }}>
            Alarm, Vorwarnung, Schwelle und Standort. Die Übersicht zeigt nur den Schnellstatus
            und ausgelöste Hinweise; die Alarm-Statusanzeigen stehen in der Outdoor-Leiste.
          </p>
        </div>
      </div>

      <div className="settings-stack" data-settings-panel>
        <article className="card settings-card" aria-labelledby="settings-alarm-title">
          <div className="card-label">Alarm</div>
          <h3 id="settings-alarm-title">Beobachtungsalarm &amp; Bz-Vorwarnung</h3>
          <p className="muted settings-intro">
            Beide Hinweise gelten nur bei geöffnetem, sichtbarem Tab – nicht in der geschlossenen
            App und nicht als Push. Ton, Vibration und Systemhinweis hängen vom Browser und den
            Geräteeinstellungen ab.
          </p>
          <div
            className="quick-alert settings-alarm-box"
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
                  {preWarningOn ? "Bz-Vorwarnung ausschalten" : "Bz-Vorwarnung einschalten"}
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
                  <strong>Ausgelöst um {fmtClock(triggeredIso)}:</strong> Alarm aktiv, dunkel und
                  nicht stark bewölkt. Jetzt lohnt ein Blick nach draußen.
                </p>
              ) : alertPhase === "armed" ? (
                <p className="quick-alert-msg" data-observe-alert-message>
                  Scharf: wartet auf Alarm, Dunkelheit und freie Sicht. Ton und Vibration, sobald
                  alles zusammenkommt{alert.notifyEnabled ? "; zusätzlich als Systemhinweis" : ""}.
                </p>
              ) : (
                <p className="quick-alert-msg muted" data-observe-alert-message>
                  Optional: Ton und Vibration, sobald Alarm, Dunkelheit und freie Sicht
                  zusammenkommen.
                  {alert.notifyEnabled ? " Systemhinweis ist eingeschaltet." : ""}
                </p>
              )}
              {alert.testMessage ? (
                <p className="quick-alert-msg" role="status" data-observe-alert-test-message>
                  {alert.testMessage}
                </p>
              ) : null}
              {alert.notifyError ? (
                <p
                  className="quick-alert-msg quick-alert-msg-on"
                  role="alert"
                  data-observe-alert-notify-error
                >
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
                    Schnellstatus. Einmal je Episode.
                  </p>
                ) : preWarningOn ? (
                  <p className="quick-alert-msg muted" data-bz-prewarning-message>
                    Scharf: meldet einmal je Episode, wenn Bz auf {bzLimit} oder tiefer fällt (GSM)
                    oder der Sonnenwind {speedLimit} oder mehr erreicht – auch bevor der
                    Beobachtungsalarm auslöst
                    {alert.notifyEnabled ? "; zusätzlich als Systemhinweis" : ""}.
                  </p>
                ) : (
                  <p className="quick-alert-msg muted" data-bz-prewarning-message>
                    Optional: einmaliger früher Hinweis, wenn Bz auf {bzLimit} oder tiefer fällt
                    (GSM) oder der Sonnenwind {speedLimit} oder mehr erreicht – unabhängig vom
                    Beobachtungsalarm. Erhöhte Fehlalarmgefahr, kein Warndienst.
                  </p>
                )}
              </div>
            </div>
          </div>
          <p className="muted settings-note">
            Die Schalter werden lokal im Browser gespeichert; der ausgelöste Zustand endet beim
            Neuladen. Nach dem Neuladen gibt der Browser Ton erst nach der ersten Berührung frei.
            „Alarm testen“ spielt Ton und Vibration sofort.
          </p>
        </article>

        <article className="card settings-card" aria-labelledby="settings-threshold-title">
          <div className="card-label">Alarmgrenze</div>
          <h3 id="settings-threshold-title">Wahrscheinlichkeitsschwelle</h3>
          <p className="muted settings-intro">
            Ab dieser Wahrscheinlichkeit gilt der Alarm im Schnellstatus als aktiv und der
            Beobachtungsalarm kann auslösen (zusätzlich nötig: Dunkelheit und freie Sicht). Die
            Wahrscheinlichkeit selbst bleibt unverändert.
          </p>
          <div className="controls">
            <label>
              Schwelle{" "}
              <select
                value={threshold}
                onChange={(e) => onThresholdChange(Number(e.target.value))}
                aria-label="Wahrscheinlichkeitsschwelle wählen"
                data-settings-threshold-select
              >
                {thresholdRows.map((r) => (
                  <option key={r.threshold} value={r.threshold}>
                    {fmtNum(r.threshold, 1)}
                  </option>
                ))}
              </select>
            </label>
            <span className="pill">gilt auch in „Prüfung“</span>
          </div>
          {thresholdRow ? (
            <p className="settings-stats" data-settings-threshold-stats>
              Bei Schwelle {fmtNum(thresholdRow.threshold, 1)}:{" "}
              <strong>{fmtNum(thresholdRow.hitRateEventsAl * 100, 1)} %</strong> der Onsets erkannt,{" "}
              <strong>{fmtNum(thresholdRow.falseAlertEpisodesPerDayAl, 2)}</strong>{" "}
              Fehlalarm-Episoden pro Tag (Test 2022–2024, AL).
            </p>
          ) : null}
          <p className="muted settings-note">
            Tiefere Schwellen erkennen mehr Onsets, erzeugen aber mehr Fehlalarme. Die Wahl wird
            lokal im Browser gespeichert und gilt auch unter „Prüfung“.{" "}
            <button
              type="button"
              className="linklike"
              onClick={onOpenValidation}
              data-settings-open-validation
            >
              Schwellentabelle und Kennzahlen unter „Prüfung“
            </button>
          </p>
        </article>

        <article className="card settings-card" aria-labelledby="settings-location-title">
          <div className="card-label">Ort</div>
          <h3 id="settings-location-title">Standort &amp; gespeicherte Orte</h3>
          <p className="settings-location" data-settings-active-location>
            {local.valid ? (
              <>
                <strong>
                  {activePlace ? `Gespeicherter Ort „${activePlace.name}“` : "Eigene Koordinaten"}
                </strong>
                {" · "}
                {fmtCoord(local.lat, "lat")}, {fmtCoord(local.lon, "lon")}
              </>
            ) : (
              <strong>Kein gültiger Standort.</strong>
            )}
          </p>
          <p className="muted settings-intro">
            {local.places.length === 0
              ? `Noch keine Orte gespeichert (maximal ${PLACES_MAX}).`
              : `${local.places.length} von ${PLACES_MAX} Orten gespeichert.`}{" "}
            Suche, Speichern, Wechseln und Löschen erfolgen unter „Vor Ort“ zusammen mit lokaler
            Sichtbarkeit und Wetter.
          </p>
          <div className="settings-actions">
            <button
              type="button"
              className="quick-edit"
              onClick={onOpenLocation}
              data-settings-open-location
            >
              Standort und gespeicherte Orte verwalten
            </button>
          </div>
        </article>
      </div>

      <p className="muted settings-footer-note" data-settings-note>
        Nachtmodus, Dimmer, „Bildschirm wach halten“ und die beiden Alarm-Statusanzeigen stehen
        in der Outdoor-Leiste unten, die sich über den Pfeil-Knopf ausblenden und unten rechts
        wieder einblenden lässt. Nachtmodus, Dimmer, Ein-/Ausblendzustand, Warnschalter,
        Systemhinweis und Wahrscheinlichkeitsschwelle werden lokal im Browser gespeichert;
        Wachhalten und ein ausgelöster Alarm gelten nur für die geöffnete Seite.
      </p>
    </div>
  );
}
