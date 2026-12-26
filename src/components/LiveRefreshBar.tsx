"use client";

import MaterialIcon from "@/components/MaterialIcon";
import { ONSET_MAX_DATA_AGE_MINUTES } from "@/lib/substorm-onset";

export interface LiveRefreshBarProps {
  fetchedAtIso: string | null;
  nowMs: number;
  refreshing: boolean;
  nextRefreshAtMs: number | null;
  dataAgeMinutes: number | null;
  onRefresh: () => void;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function fmtUtc(ms: number): string {
  const d = new Date(ms);
  if (!Number.isFinite(d.getTime())) return "–";
  return `${pad2(d.getUTCDate())}.${pad2(d.getUTCMonth() + 1)}. ${pad2(d.getUTCHours())}:${pad2(
    d.getUTCMinutes(),
  )} UTC`;
}

function ageText(minutes: number): string {
  if (minutes <= 0) return "gerade eben";
  if (minutes === 1) return "vor 1 min";
  return `vor ${minutes} min`;
}

/**
 * Live refresh status for the whole Live tab (visible on every sub-view):
 * last update, data age, countdown and manual refresh. Auto-refresh pauses while hidden.
 */
export default function LiveRefreshBar({
  fetchedAtIso,
  nowMs,
  refreshing,
  nextRefreshAtMs,
  dataAgeMinutes,
  onRefresh,
}: LiveRefreshBarProps) {
  const updatedMs = fetchedAtIso ? Date.parse(fetchedAtIso) : null;
  const ageMinutes =
    updatedMs !== null && Number.isFinite(updatedMs)
      ? Math.max(0, Math.floor((nowMs - updatedMs) / 60_000))
      : null;
  const minutesToRefresh =
    nextRefreshAtMs !== null
      ? Math.max(0, Math.ceil((nextRefreshAtMs - nowMs) / 60_000))
      : null;

  return (
    <div className="live-refresh-bar" role="status" aria-live="off" data-live-refresh-bar>
      <div className="live-refresh-text">
        <span className="live-refresh-item">
          <strong>Stand:</strong>{" "}
          {updatedMs !== null && Number.isFinite(updatedMs) ? fmtUtc(updatedMs) : "–"}
          {ageMinutes !== null ? ` · ${ageText(ageMinutes)}` : ""}
        </span>
        {dataAgeMinutes !== null ? (
          <span
            className={`chip ${dataAgeMinutes > ONSET_MAX_DATA_AGE_MINUTES ? "warn" : "ok"}`}
          >
            Datenalter {dataAgeMinutes} min
          </span>
        ) : null}
        <span className="muted live-refresh-next">
          {refreshing
            ? "wird aktualisiert …"
            : minutesToRefresh !== null
              ? `nächstes Update in ca. ${minutesToRefresh} min`
              : "Automatische Aktualisierung alle 5 min"}
        </span>
        <span className="muted live-refresh-rule">Pause, wenn der Tab nicht sichtbar ist</span>
      </div>
      <button
        type="button"
        className="btn-with-icon live-refresh-btn"
        onClick={onRefresh}
        disabled={refreshing}
      >
        <MaterialIcon name="refresh" />
        {refreshing ? "Lädt …" : "Jetzt aktualisieren"}
      </button>
    </div>
  );
}
