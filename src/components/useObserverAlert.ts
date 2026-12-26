"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AlertSettings } from "@/lib/alert-settings";
import type { QuickVerdict } from "@/lib/outdoor-status";
import {
  advanceObserverAlert,
  createObserverAlertState,
  observerAlertPhase,
  setObserverAlertArmed,
  type ObserverAlertPhase,
  type ObserverAlertState,
} from "@/lib/observer-alert";
import {
  advanceBzPreWarning,
  bzPreWarningPhase,
  createBzPreWarningState,
  formatBzPreWarningReason,
  setBzPreWarningArmed,
  type BzPreWarningPhase,
  type BzPreWarningSample,
  type BzPreWarningState,
} from "@/lib/bz-prewarning";

export type ObserverNotifyPermission = NotificationPermission | "unsupported";

export interface ObserverAlertApi {
  state: ObserverAlertState;
  phase: ObserverAlertPhase;
  toggle: () => void;
  /** Plays the alarm tone and vibration as a test (plus a test notification if enabled). */
  test: () => void;
  /** Short status text after a test, or null. */
  testMessage: string | null;
  notifyPermission: ObserverNotifyPermission;
  notifyEnabled: boolean;
  toggleNotify: () => void;
  notifyError: string | null;
  preWarningState: BzPreWarningState;
  preWarningPhase: BzPreWarningPhase;
  /** Toggles the optional Bz/solar-wind pre-warning independently of the main alert. */
  togglePreWarning: () => void;
  /** True once saved switches were applied; the caller may then persist changes. */
  prefsRestored: boolean;
}

function createAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  try {
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    return Ctor ? new Ctor() : null;
  } catch {
    return null;
  }
}

/** Two short sine tones; failures are ignored (vibration may still work). */
function playAlertTone(ctx: AudioContext | null) {
  if (!ctx) return;
  try {
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    [880, 1175].forEach((frequency, index) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = frequency;
      const t0 = now + index * 0.3;
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.22, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.26);
    });
  } catch {
    // Tone is best effort; vibration and the on-screen message still inform the user.
  }
}

function vibrate(pattern: number | number[]) {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(pattern);
    }
  } catch {
    // Vibration is optional.
  }
}

const NOTIFY_TAG = "substorm-observe-alert";
const PREWARNING_NOTIFY_TAG = "substorm-bz-prewarning";
const NOTIFY_SW_READY_TIMEOUT_MS = 6000;

type SystemNotificationResult = "service-worker" | "window" | "failed";

function basePath(): string {
  return (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/$/, "");
}

function notificationServiceWorkerUrl(): string {
  return `${basePath()}/sw.js`;
}

function initialNotifyPermission(): ObserverNotifyPermission {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission;
}

let notifyRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

/**
 * Register the notification-only service worker once per page load. The scope
 * follows NEXT_PUBLIC_BASE_PATH so GitHub Pages (/substorm-aurora-forecast/)
 * and the root build both work. Resolves null when registration is unavailable.
 */
function ensureNotifyRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return Promise.resolve(null);
  }
  if (!notifyRegistrationPromise) {
    notifyRegistrationPromise = (async () => {
      try {
        const path = basePath();
        const registration = await navigator.serviceWorker.register(notificationServiceWorkerUrl(), {
          scope: `${path}/`,
        });
        if (registration.active) return registration;
        const ready = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise<null>((resolve) => {
            window.setTimeout(() => resolve(null), NOTIFY_SW_READY_TIMEOUT_MS);
          }),
        ]);
        if (ready) return ready;
        if (registration.active) return registration;
        notifyRegistrationPromise = null;
        return null;
      } catch {
        notifyRegistrationPromise = null;
        return null;
      }
    })();
  }
  return notifyRegistrationPromise;
}

/**
 * Show a local system notification. Prefer the service worker registration
 * (required on Android Chrome, where the page Notification constructor throws
 * "Illegal constructor"); fall back to the window constructor on browsers
 * without a usable service worker.
 */
async function showSystemNotification(
  title: string,
  body: string,
  tag: string = NOTIFY_TAG,
): Promise<SystemNotificationResult> {
  if (typeof window === "undefined" || !("Notification" in window)) return "failed";
  if (Notification.permission !== "granted") return "failed";
  const registration = await ensureNotifyRegistration();
  if (registration) {
    try {
      await registration.showNotification(title, { body, tag });
      return "service-worker";
    } catch {
      // Fall through to the page constructor.
    }
  }
  try {
    const notification = new Notification(title, { body, tag });
    notification.onclick = () => {
      try {
        window.focus();
        notification.close();
      } catch {
        // Focus is best effort.
      }
    };
    return "window";
  } catch {
    return "failed";
  }
}

/**
 * Arms a local observation alert. It fires once per "Jetzt beobachten" episode
 * (alarm + darkness + usable clouds + fresh data, see deriveQuickStatus) with a
 * short tone and vibration. Optionally (after permission) it also shows a local
 * system notification. An independent optional Bz pre-warning fires once per
 * episode when Bz turns strongly southward or the solar wind becomes clearly
 * faster, even before the probability threshold is reached. No push service.
 * Only the saved switches (alert, pre-warning, system notification) are restored
 * from localStorage via the caller; triggered episodes and timestamps stay in
 * memory. Works only while the page is open and visible. State lives above the
 * sub-tabs so switching views keeps it armed.
 */
export function useObserverAlert(
  verdict: QuickVerdict | null,
  preWarningSample: BzPreWarningSample | null = null,
  storedSettings: Pick<AlertSettings, "observerAlert" | "bzPreWarning" | "systemNotify"> | null = null,
): ObserverAlertApi {
  const [state, setState] = useState<ObserverAlertState>(createObserverAlertState);
  const stateRef = useRef(state);
  const [preState, setPreState] = useState<BzPreWarningState>(createBzPreWarningState);
  const preStateRef = useRef(preState);
  const audioRef = useRef<AudioContext | null>(null);
  const [visibleTick, setVisibleTick] = useState(0);
  const [notifyPermission, setNotifyPermission] =
    useState<ObserverNotifyPermission>(initialNotifyPermission);
  const [notifyEnabled, setNotifyEnabled] = useState(false);
  const [notifyError, setNotifyError] = useState<string | null>(null);
  const [testMessage, setTestMessage] = useState<string | null>(null);
  const [prefsRestored, setPrefsRestored] = useState(false);
  const restoreAppliedRef = useRef(false);
  const testTimerRef = useRef<number | null>(null);
  const testSeqRef = useRef(0);

  const ensureAudio = useCallback(() => {
    try {
      if (!audioRef.current) audioRef.current = createAudioContext();
      if (audioRef.current && audioRef.current.state === "suspended") {
        void audioRef.current.resume().catch(() => {});
      }
    } catch {
      audioRef.current = null;
    }
    return audioRef.current;
  }, []);

  const toggle = useCallback(() => {
    const current = stateRef.current;
    const nextArmed = !current.armed;
    if (nextArmed) {
      // Created inside the click so browsers allow audio later.
      ensureAudio();
    } else {
      vibrate(0);
      if (!preStateRef.current.armed) {
        setNotifyEnabled(false);
        setNotifyError(null);
      }
    }
    const next = setObserverAlertArmed(current, nextArmed);
    stateRef.current = next;
    setState(next);
  }, [ensureAudio]);

  const togglePreWarning = useCallback(() => {
    const current = preStateRef.current;
    const nextArmed = !current.armed;
    if (nextArmed) {
      // Created inside the click so browsers allow audio later.
      ensureAudio();
    } else {
      vibrate(0);
      if (!stateRef.current.armed) {
        setNotifyEnabled(false);
        setNotifyError(null);
      }
    }
    const next = setBzPreWarningArmed(current, nextArmed);
    preStateRef.current = next;
    setPreState(next);
  }, [ensureAudio]);

  const toggleNotify = useCallback(() => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setNotifyPermission("unsupported");
      return;
    }
    if (notifyEnabled) {
      setNotifyEnabled(false);
      setNotifyError(null);
      return;
    }
    const handlePermission = (permission: NotificationPermission) => {
      setNotifyPermission(permission);
      setNotifyEnabled(permission === "granted");
      setNotifyError(permission === "granted" ? null : "Systemhinweis nicht erlaubt.");
      if (permission === "granted") void ensureNotifyRegistration();
    };
    const current = Notification.permission;
    if (current === "granted") {
      handlePermission(current);
      return;
    }
    if (current === "denied") {
      handlePermission(current);
      return;
    }
    try {
      const maybe = Notification.requestPermission(handlePermission);
      if (maybe && typeof maybe.then === "function") {
        void maybe.then(handlePermission).catch(() => {
          setNotifyError("Systemhinweis nicht erlaubt.");
        });
      }
    } catch {
      setNotifyError("Systemhinweis nicht verfügbar.");
    }
  }, [notifyEnabled]);

  const test = useCallback(async () => {
    const seq = ++testSeqRef.current;
    const ctx = ensureAudio();
    playAlertTone(ctx);
    vibrate([160, 80, 160]);
    let note = "Test ausgelöst: Ton und Vibration.";
    if (notifyEnabled) {
      if (typeof window === "undefined" || !("Notification" in window)) {
        setNotifyPermission("unsupported");
        setNotifyEnabled(false);
        note += " Systemhinweis nicht verfügbar.";
      } else if (Notification.permission !== "granted") {
        setNotifyPermission(Notification.permission);
        setNotifyEnabled(false);
        note += " Systemhinweis nicht erlaubt.";
      } else {
        const result = await showSystemNotification(
          "Polarlicht-Alarm: Test",
          "Der Systemhinweis funktioniert. Bei Alarm, Dunkelheit und freier Sicht erscheint dieser Hinweis.",
        );
        if (seq !== testSeqRef.current) return;
        if (result === "failed") {
          const permission = "Notification" in window ? Notification.permission : "unsupported";
          if (permission !== "granted") {
            setNotifyPermission(permission);
            setNotifyEnabled(false);
            note += " Systemhinweis nicht erlaubt.";
          } else {
            note += " Systemhinweis fehlgeschlagen.";
          }
        } else {
          setNotifyError(null);
          note += " Systemhinweis angezeigt.";
        }
      }
    }
    if (seq !== testSeqRef.current) return;
    setTestMessage(note);
    if (testTimerRef.current !== null) window.clearTimeout(testTimerRef.current);
    testTimerRef.current = window.setTimeout(() => {
      setTestMessage(null);
      testTimerRef.current = null;
    }, 4500);
  }, [ensureAudio, notifyEnabled]);

  // Restore the saved switches once after mount. Audio is not created here: after a
  // reload browsers only allow it inside a user gesture, so the unlock effect below
  // creates or resumes it on the first pointer, touch or key press while armed.
  useEffect(() => {
    if (storedSettings === null || restoreAppliedRef.current) return;
    restoreAppliedRef.current = true;
    if (storedSettings.observerAlert) {
      const next = setObserverAlertArmed(stateRef.current, true);
      stateRef.current = next;
      setState(next);
    }
    if (storedSettings.bzPreWarning) {
      const next = setBzPreWarningArmed(preStateRef.current, true);
      preStateRef.current = next;
      setPreState(next);
    }
    if (storedSettings.systemNotify) {
      const anyArmed = storedSettings.observerAlert || storedSettings.bzPreWarning;
      const permission =
        typeof window !== "undefined" && "Notification" in window
          ? Notification.permission
          : "unsupported";
      if (anyArmed && permission === "granted") {
        setNotifyPermission(permission);
        setNotifyEnabled(true);
        setNotifyError(null);
      } else {
        setNotifyPermission(permission);
        setNotifyEnabled(false);
        if (anyArmed) setNotifyError("Systemhinweis nicht verfügbar oder nicht erlaubt.");
      }
    }
    setPrefsRestored(true);
  }, [storedSettings]);

  // A restored alert may be armed without a fresh user gesture. Unlock Web Audio
  // on the first pointer, touch or key press so a later trigger can play its tone.
  useEffect(() => {
    if (!state.armed && !preState.armed) return;
    if (typeof window === "undefined") return;
    const unlock = () => {
      ensureAudio();
    };
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("touchstart", unlock, { passive: true });
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("touchstart", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, [state.armed, preState.armed, ensureAudio]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      setVisibleTick((value) => value + 1);
      if (typeof window !== "undefined" && "Notification" in window) {
        const permission = Notification.permission;
        setNotifyPermission(permission);
        if (permission !== "granted") setNotifyEnabled(false);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    const canTrigger =
      typeof document === "undefined" || document.visibilityState === "visible";
    const step = advanceObserverAlert(stateRef.current, verdict, Date.now(), canTrigger);
    if (step.state !== stateRef.current) {
      stateRef.current = step.state;
      setState(step.state);
    }
    if (step.trigger) {
      playAlertTone(audioRef.current);
      vibrate([250, 120, 250, 120, 400]);
      if (notifyEnabled && typeof window !== "undefined" && "Notification" in window) {
        if (Notification.permission !== "granted") {
          setNotifyPermission(Notification.permission);
          setNotifyEnabled(false);
        } else {
          void showSystemNotification(
            "Polarlicht: Jetzt beobachten",
            "Alarm aktiv, dunkel und nicht stark bewölkt. Jetzt lohnt ein Blick nach draußen.",
          ).then((result) => {
            if (result !== "failed") {
              setNotifyError(null);
              return;
            }
            if ("Notification" in window && Notification.permission !== "granted") {
              setNotifyPermission(Notification.permission);
              setNotifyEnabled(false);
              setNotifyError("Systemhinweis nicht erlaubt.");
            } else {
              setNotifyError("Systemhinweis konnte nicht angezeigt werden.");
            }
          });
        }
      }
    }
  }, [verdict, state.armed, visibleTick, notifyEnabled]);

  const preObservedAt = preWarningSample?.observedAtMs ?? null;
  const preBz = preWarningSample?.bzGsm ?? null;
  const preSpeed = preWarningSample?.speedKmS ?? null;

  useEffect(() => {
    const canTrigger =
      typeof document === "undefined" || document.visibilityState === "visible";
    const sample: BzPreWarningSample = {
      observedAtMs: preObservedAt,
      bzGsm: preBz,
      speedKmS: preSpeed,
    };
    const step = advanceBzPreWarning(preStateRef.current, sample, Date.now(), canTrigger);
    if (step.state !== preStateRef.current) {
      preStateRef.current = step.state;
      setPreState(step.state);
    }
    if (!step.trigger) return;
    playAlertTone(audioRef.current);
    vibrate([180, 80, 180]);
    if (!notifyEnabled || typeof window === "undefined" || !("Notification" in window)) return;
    if (Notification.permission !== "granted") {
      setNotifyPermission(Notification.permission);
      setNotifyEnabled(false);
      setNotifyError("Systemhinweis nicht erlaubt.");
      return;
    }
    const reason = formatBzPreWarningReason(step.state);
    void showSystemNotification(
      "Polarlicht-Vorwarnung",
      `${reason}. Aktivität kann in den nächsten Minuten steigen. Gilt nur bei geöffnetem Tab.`,
      PREWARNING_NOTIFY_TAG,
    ).then((result) => {
      if (result !== "failed") {
        setNotifyError(null);
        return;
      }
      if ("Notification" in window && Notification.permission !== "granted") {
        setNotifyPermission(Notification.permission);
        setNotifyEnabled(false);
        setNotifyError("Systemhinweis nicht erlaubt.");
      } else {
        setNotifyError("Systemhinweis konnte nicht angezeigt werden.");
      }
    });
  }, [preObservedAt, preBz, preSpeed, preState.armed, visibleTick, notifyEnabled]);

  useEffect(
    () => () => {
      if (testTimerRef.current !== null) window.clearTimeout(testTimerRef.current);
      try {
        if (audioRef.current) void audioRef.current.close().catch(() => {});
      } catch {
        // Ignore close errors.
      }
      audioRef.current = null;
    },
    [],
  );

  return {
    state,
    phase: observerAlertPhase(state),
    toggle,
    test,
    testMessage,
    notifyPermission,
    notifyEnabled,
    toggleNotify,
    notifyError,
    preWarningState: preState,
    preWarningPhase: bzPreWarningPhase(preState),
    togglePreWarning,
    prefsRestored,
  };
}
