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

export interface ObserverAlertApi {
  state: ObserverAlertState;
  phase: ObserverAlertPhase;
  toggle: () => void;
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

/**
 * Arms a local observation alert. It fires once per "Jetzt beobachten" episode
 * (alarm + darkness + usable clouds + fresh data, see deriveQuickStatus) with a
 * short tone and vibration. No push notification, no storage; only while the page
 * is open and visible. State lives above the sub-tabs so switching views keeps it armed.
 */
export function useObserverAlert(verdict: QuickVerdict | null): ObserverAlertApi {
  const [state, setState] = useState<ObserverAlertState>(createObserverAlertState);
  const stateRef = useRef(state);
  const audioRef = useRef<AudioContext | null>(null);
  const [visibleTick, setVisibleTick] = useState(0);

  const toggle = useCallback(() => {
    const current = stateRef.current;
    const nextArmed = !current.armed;
    if (nextArmed) {
      // Created inside the click so browsers allow audio later.
      try {
        if (!audioRef.current) audioRef.current = createAudioContext();
        if (audioRef.current && audioRef.current.state === "suspended") {
          void audioRef.current.resume().catch(() => {});
        }
      } catch {
        audioRef.current = null;
      }
    } else {
      try {
        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
          navigator.vibrate(0);
        }
      } catch {
        // Ignore vibration errors.
      }
    }
    const next = setObserverAlertArmed(current, nextArmed);
    stateRef.current = next;
    setState(next);
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "visible") setVisibleTick((value) => value + 1);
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
      try {
        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
          navigator.vibrate([250, 120, 250, 120, 400]);
        }
      } catch {
        // Vibration is optional; the tone and the message remain.
      }
    }
  }, [verdict, state.armed, visibleTick]);

  useEffect(
    () => () => {
      try {
        if (audioRef.current) void audioRef.current.close().catch(() => {});
      } catch {
        // Ignore close errors.
      }
      audioRef.current = null;
    },
    [],
  );

  return { state, phase: observerAlertPhase(state), toggle };
}
