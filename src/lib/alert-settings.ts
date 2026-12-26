/**
 * Local warning preferences: observation alert, Bz pre-warning, system notification
 * switch and probability threshold. Stored only in the browser (localStorage); no
 * server, no cookies. Runtime state (triggered episodes, last trigger time) is
 * deliberately not stored.
 */

export const ALERT_STORAGE_KEY = "substorm-alert-v1";
export const ALERT_THRESHOLD_DEFAULT = 0.5;
export const ALERT_THRESHOLD_VALUES: readonly number[] = Object.freeze([0.2, 0.3, 0.4, 0.5, 0.6]);

export interface AlertSettings {
  observerAlert: boolean;
  bzPreWarning: boolean;
  systemNotify: boolean;
  threshold: number;
}

export const DEFAULT_ALERT_SETTINGS: AlertSettings = Object.freeze({
  observerAlert: false,
  bzPreWarning: false,
  systemNotify: false,
  threshold: ALERT_THRESHOLD_DEFAULT,
});

/** Accept only the fixed threshold choices; everything else falls back to 0.5. */
export function normalizeAlertThreshold(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return ALERT_THRESHOLD_DEFAULT;
  const match = ALERT_THRESHOLD_VALUES.find((option) => Math.abs(option - value) < 1e-9);
  return match ?? ALERT_THRESHOLD_DEFAULT;
}

/** Parse stored JSON; never throws, invalid fields fall back to safe defaults. */
export function parseAlertSettings(raw: string | null): AlertSettings {
  if (typeof raw !== "string" || raw.length === 0) {
    return { ...DEFAULT_ALERT_SETTINGS };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_ALERT_SETTINGS };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ...DEFAULT_ALERT_SETTINGS };
  }
  const record = parsed as Record<string, unknown>;
  return {
    observerAlert: record.observerAlert === true,
    bzPreWarning: record.bzPreWarning === true,
    systemNotify: record.systemNotify === true,
    threshold: normalizeAlertThreshold(record.threshold),
  };
}

/** Stable JSON for localStorage; values are normalized first. */
export function serializeAlertSettings(settings: AlertSettings): string {
  return JSON.stringify({
    observerAlert: settings.observerAlert === true,
    bzPreWarning: settings.bzPreWarning === true,
    systemNotify: settings.systemNotify === true,
    threshold: normalizeAlertThreshold(settings.threshold),
  });
}
