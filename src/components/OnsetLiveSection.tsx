"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ONSET_MAX_DATA_AGE_MINUTES,
  buildSubstormOnsetStatus,
  loadOnsetModels,
  type OnsetLiveDataResult,
  type OnsetModelLoadState,
  type OnsetModelSet,
} from "@/lib/substorm-onset";
import {
  buildOnsetHistory,
  type OnsetHistoryComputationState,
  type OnsetHistoryResult,
} from "@/lib/substorm-onset-history";
import {
  ONSET_ARCHIVE_DEFAULT_URL,
  fetchOnsetArchive,
  type OnsetArchiveState,
} from "@/lib/substorm-onset-archive";
import {
  fetchOnsetVerification,
  type OnsetVerification,
} from "@/lib/substorm-onset-verification";
import { buildOnsetSummary } from "@/lib/substorm-onset-summary";
import { onsetHoldoutBaseRates } from "@/lib/substorm-onset-holdout";
import type {
  OnsetHistoryWorkerRequest,
  OnsetHistoryWorkerResponse,
} from "@/lib/substorm-onset-worker-types";
import OnsetCard from "@/components/OnsetCard";
import OnsetHistoryCard from "@/components/OnsetHistoryCard";

export interface OnsetLiveSectionProps {
  live: OnsetLiveDataResult;
  fetchedAtIso: string | null;
  nowMs: number;
  refreshing: boolean;
  liveLoading: boolean;
  nextRefreshAtMs: number | null;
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
 * Coordinates the Onset tile and its history card: shared model loading, status builder,
 * reconstructed history in a Web Worker (with main-thread fallback), archive fetch,
 * verification fetch and the outdoor-friendly refresh bar.
 */
export default function OnsetLiveSection({
  live,
  fetchedAtIso,
  nowMs,
  refreshing,
  liveLoading,
  nextRefreshAtMs,
  onRefresh,
}: OnsetLiveSectionProps) {
  const [models, setModels] = useState<OnsetModelSet | null>(null);
  const [modelState, setModelState] = useState<OnsetModelLoadState>("loading");
  const [modelAttempt, setModelAttempt] = useState(0);

  const [history, setHistory] = useState<OnsetHistoryResult | null>(null);
  const [historyState, setHistoryState] = useState<OnsetHistoryComputationState>("idle");
  const [historyError, setHistoryError] = useState<string | null>(null);
  const requestIdRef = useRef(0);
  const workerRef = useRef<Worker | null>(null);
  const workerDisabledRef = useRef(false);

  const [archiveState, setArchiveState] = useState<OnsetArchiveState>({
    archive: null,
    loading: true,
    error: null,
    unavailable: false,
  });
  const [verification, setVerification] = useState<OnsetVerification | null>(null);
  const [verificationError, setVerificationError] = useState<string | null>(null);

  // Load the frozen model bundle once (retryable after an error).
  useEffect(() => {
    let cancelled = false;
    setModelState("loading");
    const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
    const baseUrl = new URL(
      `${basePath}/models/substorm-onset/`,
      window.location.origin,
    ).href;
    loadOnsetModels(baseUrl).then(
      (loaded) => {
        if (cancelled) return;
        setModels(loaded);
        setModelState("ready");
      },
      () => {
        if (cancelled) return;
        setModels(null);
        setModelState("error");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [modelAttempt]);

  const retryModels = useCallback(() => setModelAttempt((value) => value + 1), []);

  const status = useMemo(
    () =>
      buildSubstormOnsetStatus({
        data: live.data,
        dataError: live.error,
        models,
        modelState,
        nowMs,
      }),
    [live, models, modelState, nowMs],
  );

  // Reconstruct the last 24 h in a Web Worker; fall back to a deferred main-thread run.
  useEffect(() => {
    const data = live.data;
    if (!data || modelState !== "ready" || !models) {
      setHistory(null);
      setHistoryState("idle");
      setHistoryError(null);
      return;
    }
    let cancelled = false;
    const requestId = ++requestIdRef.current;
    setHistoryState("computing");
    setHistoryError(null);

    const computeMainThread = () => {
      const timer = window.setTimeout(() => {
        if (cancelled) return;
        try {
          const result = buildOnsetHistory({ data, models });
          if (cancelled) return;
          setHistory(result);
          setHistoryState("ok");
        } catch (error) {
          if (cancelled) return;
          setHistoryError(
            error instanceof Error ? error.message : "Verlauf konnte nicht berechnet werden.",
          );
          setHistoryState("error");
        }
      }, 0);
      return () => window.clearTimeout(timer);
    };

    let fallbackCleanup: (() => void) | null = null;
    let usedWorker = false;
    if (!workerDisabledRef.current && typeof Worker !== "undefined") {
      try {
        if (!workerRef.current) {
          workerRef.current = new Worker(
            new URL("../workers/onset-history.worker.ts", import.meta.url),
          );
        }
        const worker = workerRef.current;
        worker.onmessage = (event: MessageEvent<OnsetHistoryWorkerResponse>) => {
          const message = event.data;
          if (!message || message.id !== requestIdRef.current || cancelled) return;
          if (message.ok) {
            setHistory(message.history);
            setHistoryState("ok");
            setHistoryError(null);
          } else {
            // The worker could not load or run the models; fall back to the main thread.
            workerDisabledRef.current = true;
            worker.onmessage = null;
            worker.terminate();
            workerRef.current = null;
            if (!cancelled) fallbackCleanup = computeMainThread();
          }
        };
        worker.onerror = () => {
          workerDisabledRef.current = true;
          worker.onmessage = null;
          worker.terminate();
          workerRef.current = null;
          if (!cancelled && fallbackCleanup === null) fallbackCleanup = computeMainThread();
        };
        const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
        const modelsUrl = new URL(
          `${basePath}/models/substorm-onset/`,
          window.location.origin,
        ).href;
        const request: OnsetHistoryWorkerRequest = { id: requestId, data, modelsUrl };
        worker.postMessage(request);
        usedWorker = true;
      } catch {
        workerDisabledRef.current = true;
        usedWorker = false;
      }
    }
    if (!usedWorker) fallbackCleanup = computeMainThread();

    return () => {
      cancelled = true;
      fallbackCleanup?.();
    };
  }, [live.data, models, modelState]);

  useEffect(
    () => () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    },
    [],
  );

  // Archive: public file on the orphan branch `onset-log` (override via env for previews).
  const archiveUrl = process.env.NEXT_PUBLIC_ONSET_ARCHIVE_URL ?? ONSET_ARCHIVE_DEFAULT_URL;
  useEffect(() => {
    let cancelled = false;
    setArchiveState((previous) => ({ ...previous, loading: true }));
    fetchOnsetArchive(archiveUrl).then((result) => {
      if (cancelled) return;
      if (result.archive) {
        setArchiveState({ archive: result.archive, loading: false, error: null, unavailable: false });
      } else {
        setArchiveState((previous) => ({
          archive: previous.archive,
          loading: false,
          error: result.error,
          unavailable: result.unavailable,
        }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [archiveUrl, fetchedAtIso]);

  // Daily OMNI-AL verification file from the deployed site (override via env for previews).
  const verificationUrl = useMemo(() => {
    const configured = process.env.NEXT_PUBLIC_ONSET_VERIFICATION_URL;
    if (configured) return configured;
    const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
    return `${basePath}/data/onset-verification.json`;
  }, []);
  useEffect(() => {
    let cancelled = false;
    fetchOnsetVerification(verificationUrl).then((result) => {
      if (cancelled) return;
      setVerification(result.verification);
      setVerificationError(result.error);
    });
    return () => {
      cancelled = true;
    };
  }, [verificationUrl, fetchedAtIso]);

  const summary = useMemo(() => {
    if (!status.probabilities) return null;
    return buildOnsetSummary({
      probabilities: status.probabilities,
      history,
      baseRates: onsetHoldoutBaseRates(),
    });
  }, [status.probabilities, history]);

  const updatedMs = fetchedAtIso ? Date.parse(fetchedAtIso) : null;
  const ageMinutes =
    updatedMs !== null && Number.isFinite(updatedMs)
      ? Math.max(0, Math.floor((nowMs - updatedMs) / 60_000))
      : null;
  const minutesToRefresh =
    nextRefreshAtMs !== null
      ? Math.max(0, Math.ceil((nextRefreshAtMs - nowMs) / 60_000))
      : null;
  const dataAge = status.dataAgeMinutes;

  return (
    <div className="onset-live-section">
      <div className="live-refresh-bar" role="status" aria-live="off" data-live-refresh-bar>
        <div className="live-refresh-text">
          <span className="live-refresh-item">
            <strong>Stand:</strong> {updatedMs !== null && Number.isFinite(updatedMs) ? fmtUtc(updatedMs) : "–"}
            {ageMinutes !== null ? ` · ${ageText(ageMinutes)}` : ""}
          </span>
          {dataAge !== null ? (
            <span
              className={`chip ${dataAge > ONSET_MAX_DATA_AGE_MINUTES ? "warn" : "ok"}`}
            >
              Datenalter {dataAge} min
            </span>
          ) : null}
          <span className="muted live-refresh-next">
            {refreshing || liveLoading
              ? "wird aktualisiert …"
              : minutesToRefresh !== null
                ? `nächstes Update in ca. ${minutesToRefresh} min`
                : "Automatische Aktualisierung alle 5 min"}
          </span>
          <span className="muted live-refresh-rule">
            Pause, wenn der Tab nicht sichtbar ist
          </span>
        </div>
        <button
          type="button"
          className="live-refresh-btn"
          onClick={onRefresh}
          disabled={refreshing || liveLoading}
        >
          {refreshing || liveLoading ? "Lädt …" : "Jetzt aktualisieren"}
        </button>
      </div>

      <OnsetCard
        status={status}
        modelState={modelState}
        summary={summary}
        historyReady={historyState === "ok" && history !== null}
        onRetryModels={retryModels}
      />
      <OnsetHistoryCard
        live={live}
        status={status}
        models={models}
        modelState={modelState}
        reconstructed={history}
        historyState={historyState}
        historyError={historyError}
        archiveState={archiveState}
        verification={verification}
        verificationError={verificationError}
        nowMs={nowMs}
        onRetryModels={retryModels}
      />
    </div>
  );
}
