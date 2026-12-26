/**
 * Local observation alert ("Beobachtungsalarm vor Ort").
 *
 * Pure state logic: fires once per episode in which the quick status says
 * "Jetzt beobachten" (which already requires alarm + darkness + usable clouds and
 * fresh data). It never fires for any other verdict. Works only while the page is
 * open; there is no push notification. Runtime state is not stored; only the
 * user's on/off switch is saved locally by the UI (substorm-alert-v1).
 */
import type { QuickVerdict } from "./outdoor-status.ts";

export interface ObserverAlertState {
  armed: boolean;
  /** True after the alert fired for the current "observe" episode. */
  alertedForEpisode: boolean;
  lastTriggeredAtMs: number | null;
}

export type ObserverAlertPhase = "off" | "armed" | "triggered";

export function createObserverAlertState(): ObserverAlertState {
  return { armed: false, alertedForEpisode: false, lastTriggeredAtMs: null };
}

export function observerAlertPhase(state: ObserverAlertState): ObserverAlertPhase {
  if (!state.armed) return "off";
  return state.alertedForEpisode ? "triggered" : "armed";
}

export function setObserverAlertArmed(state: ObserverAlertState, armed: boolean): ObserverAlertState {
  if (!armed) return createObserverAlertState();
  if (state.armed) return state;
  return { armed: true, alertedForEpisode: false, lastTriggeredAtMs: null };
}

export interface ObserverAlertStep {
  state: ObserverAlertState;
  trigger: boolean;
}

/**
 * Advance the state for a new verdict. `canTrigger` is false while the tab is hidden;
 * the alert then waits until the tab is visible again (if the verdict still matches).
 */
export function advanceObserverAlert(
  previous: ObserverAlertState,
  verdict: QuickVerdict | null,
  nowMs: number,
  canTrigger = true,
): ObserverAlertStep {
  if (!previous.armed) return { state: previous, trigger: false };
  if (verdict !== "observe") {
    if (!previous.alertedForEpisode) return { state: previous, trigger: false };
    return { state: { ...previous, alertedForEpisode: false }, trigger: false };
  }
  if (previous.alertedForEpisode || !canTrigger || !Number.isFinite(nowMs)) {
    return { state: previous, trigger: false };
  }
  return {
    state: { ...previous, alertedForEpisode: true, lastTriggeredAtMs: nowMs },
    trigger: true,
  };
}
