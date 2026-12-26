/**
 * Local outdoor settings: night mode, screen dimmer and collapsed outdoor bar.
 * Stored only in the browser (localStorage); no server, no cookies.
 */

export const OUTDOOR_STORAGE_KEY = "substorm-outdoor-v1";
export const DIMMER_MIN = 0;
export const DIMMER_MAX = 80;
export const DIMMER_STEP = 10;

export interface OutdoorSettings {
  night: boolean;
  dimmer: number;
  collapsed: boolean;
}

export const DEFAULT_OUTDOOR_SETTINGS: OutdoorSettings = Object.freeze({
  night: false,
  dimmer: DIMMER_MIN,
  collapsed: false,
});

/** Clamp to 0..80 % and snap to 10 % steps. Invalid input becomes 0. */
export function clampDimmer(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DIMMER_MIN;
  const snapped = Math.round(value / DIMMER_STEP) * DIMMER_STEP;
  return Math.max(DIMMER_MIN, Math.min(DIMMER_MAX, snapped));
}

/** One dimmer button step, clamped to the valid range. */
export function adjustDimmer(current: number, delta: number): number {
  const base = typeof current === "number" && Number.isFinite(current) ? current : DIMMER_MIN;
  const step = typeof delta === "number" && Number.isFinite(delta) ? delta : 0;
  return clampDimmer(base + step);
}

/** CSS opacity for the black dimmer overlay (0..0.8). */
export function dimmerOpacity(dimmer: number): number {
  return clampDimmer(dimmer) / 100;
}

/** Parse stored JSON; never throws, invalid fields fall back to safe defaults. */
export function parseOutdoorSettings(raw: string | null): OutdoorSettings {
  if (typeof raw !== "string" || raw.length === 0) {
    return { ...DEFAULT_OUTDOOR_SETTINGS };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_OUTDOOR_SETTINGS };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ...DEFAULT_OUTDOOR_SETTINGS };
  }
  const record = parsed as Record<string, unknown>;
  return {
    night: record.night === true,
    dimmer: clampDimmer(record.dimmer),
    collapsed: record.collapsed === true,
  };
}

/** Stable JSON for localStorage; values are normalized first. */
export function serializeOutdoorSettings(settings: OutdoorSettings): string {
  return JSON.stringify({
    night: settings.night === true,
    dimmer: clampDimmer(settings.dimmer),
    collapsed: settings.collapsed === true,
  });
}

/**
 * Tiny blocking script for layout.tsx. Runs before first paint and sets night mode,
 * dimmer and collapsed outdoor bar from localStorage, so an outdoor phone does not
 * flash a bright blue page and a hidden bar does not appear briefly.
 * Keep this logic in sync with parseOutdoorSettings/clampDimmer (tested in outdoor-status.test.ts).
 */
export function outdoorBootScript(): string {
  return (
    `(function(){try{var raw=localStorage.getItem(${JSON.stringify(OUTDOOR_STORAGE_KEY)});` +
    `var s=raw?JSON.parse(raw):null;if(!s||typeof s!=="object"){return;}` +
    `if(s.night===true){document.documentElement.dataset.night="true";}` +
    `if(s.collapsed===true){document.documentElement.dataset.outdoorCollapsed="true";}` +
    `if(typeof s.dimmer==="number"&&isFinite(s.dimmer)){` +
    `var d=Math.max(${DIMMER_MIN},Math.min(${DIMMER_MAX},Math.round(s.dimmer/${DIMMER_STEP})*${DIMMER_STEP}));` +
    `document.documentElement.style.setProperty("--dimmer-opacity",String(d/100));}` +
    `}catch(e){}})();`
  );
}
