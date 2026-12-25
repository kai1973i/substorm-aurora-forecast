"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { QuickVerdict } from "@/lib/outdoor-status";
import {
  advanceObserverAlert,
  createObserverAlertState,
  observerAlertPhase,
  setObserverAlertArmed,
  type ObserverAlertPhase,
  type ObserverAlertState,
} from "@/lib/observer-alert";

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

function initialNotifyPermission(): ObserverNotifyPermission {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission;
}

function showSystemNotification(title: string, body: string): boolean {
  if (typeof window === "undefined" || !("Notification" in window)) return false;
  if (Notification.permission !== "granted") return false;
  try {
    const notification = new Notification(title, { body, tag: "substorm-observe-alert" });
    notification.onclick = () => {
      try {
        window.focus();
        notification.close();
      } catch {
        // Focus is best effort.
      }
    };
    return true;
  } catch {
    return false;
  }
}

/**
 * Arms a local observation alert. It fires once per "Jetzt beobachten" episode
 * (alarm + darkness + usable clouds + fresh data, see deriveQuickStatus) with a
 * short tone and vibration. Optionally (after permission) it also shows a local
 * system notification. No push service and no storage; only while the page is
 * open and visible. State lives above the sub-tabs so switching views keeps it
 * armed.
 */
export function useObserverAlert(verdict: QuickVerdict | null): ObserverAlertApi {
  const [state, setState] = useState<ObserverAlertState>(createObserverAlertState);
  const stateRef = useRef(state);
  const audioRef = useRef<AudioContext | null>(null);
  const [visibleTick, setVisibleTick] = useState(0);
  const [notifyPermission, setNotifyPermission] =
    useState<ObserverNotifyPermission>(initialNotifyPermission);
  const [notifyEnabled, setNotifyEnabled] = useState(false);
  const [notifyError, setNotifyError] = useState<string | null>(null);
  const [testMessage, setTestMessage] = useState<string | null>(null);
  const testTimerRef = useRef<number | null>(null);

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
      setNotifyEnabled(false);
      setNotifyError(null);
    }
    const next = setObserverAlertArmed(current, nextArmed);
    stateRef.current = next;
    setState(next);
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

  const test = useCallback(() => {
    const ctx = ensureAudio();
    playAlertTone(ctx);
    vibrate([160, 80, 160]);
    let note = "Test ausgelöst: Ton und Vibration.";
    if (notifyEnabled) {
      if (Notification.permission !== "granted") {
        setNotifyPermission(Notification.permission);
        setNotifyEnabled(false);
        note += " Systemhinweis nicht erlaubt.";
      } else if (
        showSystemNotification(
          "Polarlicht-Alarm: Test",
          "Der Systemhinweis funktioniert. Bei Alarm, Dunkelheit und freier Sicht erscheint dieser Hinweis.",
        )
      ) {
        note += " Systemhinweis angezeigt.";
      } else {
        note += " Systemhinweis fehlgeschlagen.";
      }
    }
    setTestMessage(note);
    if (testTimerRef.current !== null) window.clearTimeout(testTimerRef.current);
    testTimerRef.current = window.setTimeout(() => {
      setTestMessage(null);
      testTimerRef.current = null;
    }, 4500);
  }, [ensureAudio, notifyEnabled]);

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
          showSystemNotification(
            "Polarlicht: Jetzt beobachten",
            "Alarm aktiv, dunkel und nicht stark bewölkt. Jetzt lohnt ein Blick nach draußen.",
          );
        }
      }
    }
  }, [verdict, state.armed, visibleTick, notifyEnabled]);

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
  };
}
