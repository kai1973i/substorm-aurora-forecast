/**
 * Optional early ("Bz") pre-warning for the local observation alert.
 *
 * Pure state logic: fires once per episode when the current solar wind is
 * strongly southward (Bz GSM <= -8 nT) or clearly fast (>= 550 km/s), even
 * before the 60-minute probability reaches the user's alarm threshold. It uses
 * the same existing SWPC values as the quick status, only while the page is
 * open and visible; runtime state stays in memory, only the on/off switch is
 * saved locally by the UI (substorm-alert-v1). Higher false-alarm risk than the
 * main alert by design; this is a heads-up, not a forecast or warning service.
 *
 * Hysteresis: an episode stays active while Bz <= -5 nT or speed >= 500 km/s
 * and must clear before a new warning can fire.
 */

export type BzPreWarningReason = "bz_south" | "speed_high";
export type BzPreWarningPhase = "off" | "armed" | "triggered";

export const BZ_PREWARNING_BZ_SOUTH_NT = -8;
export const BZ_PREWARNING_BZ_CLEAR_NT = -5;
export const BZ_PREWARNING_SPEED_KM_S = 550;
export const BZ_PREWARNING_SPEED_CLEAR_KM_S = 500;
export const BZ_PREWARNING_MAX_DATA_AGE_MINUTES = 15;

export interface BzPreWarningSample {
  /** Observation time of the latest solar-wind value (ms UTC); null if unknown. */
  observedAtMs: number | null;
  /** Latest Bz GSM in nT; null if missing. */
  bzGsm: number | null;
  /** Latest solar-wind speed in km/s; null if missing. */
  speedKmS: number | null;
}

export interface BzPreWarningState {
  armed: boolean;
  /** True while the current episode (with hysteresis) has not cleared. */
  active: boolean;
  /** True after the warning fired for the current episode. */
  triggeredForEpisode: boolean;
  lastTriggeredAtMs: number | null;
  lastReasons: BzPreWarningReason[];
  lastBzGsm: number | null;
  lastSpeedKmS: number | null;
}

export interface BzPreWarningStep {
  state: BzPreWarningState;
  trigger: boolean;
}

export function createBzPreWarningState(): BzPreWarningState {
  return {
    armed: false,
    active: false,
    triggeredForEpisode: false,
    lastTriggeredAtMs: null,
    lastReasons: [],
    lastBzGsm: null,
    lastSpeedKmS: null,
  };
}

export function bzPreWarningPhase(state: BzPreWarningState): BzPreWarningPhase {
  if (!state.armed) return "off";
  return state.triggeredForEpisode ? "triggered" : "armed";
}

export function setBzPreWarningArmed(
  state: BzPreWarningState,
  armed: boolean,
): BzPreWarningState {
  if (!armed) return createBzPreWarningState();
  if (state.armed) return state;
  return { ...createBzPreWarningState(), armed: true };
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Advance the pre-warning state for a new solar-wind sample. Stale or missing
 * data never triggers and never changes the state. A hidden tab (`canTrigger`
 * false) enters the episode without firing and waits for the tab to become
 * visible while the entering condition still holds.
 */
export function advanceBzPreWarning(
  previous: BzPreWarningState,
  sample: BzPreWarningSample | null,
  nowMs: number,
  canTrigger = true,
  maxAgeMinutes = BZ_PREWARNING_MAX_DATA_AGE_MINUTES,
): BzPreWarningStep {
  const unchanged: BzPreWarningStep = { state: previous, trigger: false };
  if (!previous.armed) return unchanged;
  if (!sample || !finite(nowMs) || !finite(sample.observedAtMs)) return unchanged;
  const maxAgeMs =
    finite(maxAgeMinutes) && maxAgeMinutes >= 0
      ? maxAgeMinutes * 60_000
      : BZ_PREWARNING_MAX_DATA_AGE_MINUTES * 60_000;
  const ageMs = Math.max(0, nowMs - sample.observedAtMs);
  if (ageMs > maxAgeMs) return unchanged;

  const bz = finite(sample.bzGsm) ? sample.bzGsm : null;
  const speed = finite(sample.speedKmS) ? sample.speedKmS : null;
  const enter =
    (bz !== null && bz <= BZ_PREWARNING_BZ_SOUTH_NT) ||
    (speed !== null && speed >= BZ_PREWARNING_SPEED_KM_S);
  const hold =
    (bz !== null && bz <= BZ_PREWARNING_BZ_CLEAR_NT) ||
    (speed !== null && speed >= BZ_PREWARNING_SPEED_CLEAR_KM_S);

  if (!previous.active) {
    if (!enter) return unchanged;
    if (!canTrigger) {
      return { state: { ...previous, active: true, triggeredForEpisode: false }, trigger: false };
    }
    const reasons: BzPreWarningReason[] = [];
    if (bz !== null && bz <= BZ_PREWARNING_BZ_SOUTH_NT) reasons.push("bz_south");
    if (speed !== null && speed >= BZ_PREWARNING_SPEED_KM_S) reasons.push("speed_high");
    return {
      state: {
        ...previous,
        active: true,
        triggeredForEpisode: true,
        lastTriggeredAtMs: nowMs,
        lastReasons: reasons,
        lastBzGsm: bz,
        lastSpeedKmS: speed,
      },
      trigger: true,
    };
  }

  if (!hold) {
    return {
      state: { ...previous, active: false, triggeredForEpisode: false },
      trigger: false,
    };
  }

  if (!previous.triggeredForEpisode && enter && canTrigger) {
    const reasons: BzPreWarningReason[] = [];
    if (bz !== null && bz <= BZ_PREWARNING_BZ_SOUTH_NT) reasons.push("bz_south");
    if (speed !== null && speed >= BZ_PREWARNING_SPEED_KM_S) reasons.push("speed_high");
    return {
      state: {
        ...previous,
        active: true,
        triggeredForEpisode: true,
        lastTriggeredAtMs: nowMs,
        lastReasons: reasons,
        lastBzGsm: bz,
        lastSpeedKmS: speed,
      },
      trigger: true,
    };
  }

  return unchanged;
}

function signedDecimal(value: number, digits: number): string {
  const rounded = Number(value.toFixed(digits));
  const sign = rounded < 0 ? "−" : "";
  const abs = Math.abs(rounded).toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `${sign}${abs}`;
}

/** Text for a triggered warning, e.g. "Bz −10,2 nT (stark südlich) und Sonnenwind 580 km/s (schnell)". */
export function formatBzPreWarningReason(
  state: Pick<BzPreWarningState, "lastReasons" | "lastBzGsm" | "lastSpeedKmS">,
): string {
  const parts: string[] = [];
  if (state.lastReasons.includes("bz_south") && finite(state.lastBzGsm)) {
    parts.push(`Bz ${signedDecimal(state.lastBzGsm, 1)} nT (stark südlich)`);
  }
  if (state.lastReasons.includes("speed_high") && finite(state.lastSpeedKmS)) {
    parts.push(`Sonnenwind ${signedDecimal(state.lastSpeedKmS, 0)} km/s (schnell)`);
  }
  return parts.length > 0 ? parts.join(" und ") : "Bz stark südlich oder Sonnenwind schnell";
}
