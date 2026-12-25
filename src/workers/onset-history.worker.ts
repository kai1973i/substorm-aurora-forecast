import { buildOnsetHistory } from "@/lib/substorm-onset-history";
import { loadSubstormOnsetModels, type OnsetModelSet } from "@/lib/substorm-onset-models";
import type {
  OnsetHistoryWorkerRequest,
  OnsetHistoryWorkerResponse,
} from "@/lib/substorm-onset-worker-types";

const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<OnsetHistoryWorkerRequest>) => void) | null;
  postMessage: (message: OnsetHistoryWorkerResponse) => void;
};

let modelsPromise: Promise<OnsetModelSet> | null = null;

scope.onmessage = (event) => {
  const message = event.data;
  if (!message || typeof message.id !== "number" || !message.data || !message.modelsUrl) return;
  const { id, data, modelsUrl } = message;
  if (!modelsPromise) {
    modelsPromise = loadSubstormOnsetModels(modelsUrl).catch((error: unknown) => {
      modelsPromise = null;
      throw error;
    });
  }
  modelsPromise
    .then((models) => {
      const history = buildOnsetHistory({ data, models });
      scope.postMessage({ id, ok: true, history });
    })
    .catch((error: unknown) => {
      scope.postMessage({
        id,
        ok: false,
        error: error instanceof Error ? error.message : "Verlauf im Worker fehlgeschlagen.",
      });
    });
};
