import { buildOnsetHistory } from "@/lib/substorm-onset-history";
import type {
  OnsetHistoryWorkerRequest,
  OnsetHistoryWorkerResponse,
} from "@/lib/substorm-onset-worker-types";

const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<OnsetHistoryWorkerRequest>) => void) | null;
  postMessage: (message: OnsetHistoryWorkerResponse) => void;
};

scope.onmessage = (event) => {
  const message = event.data;
  if (
    !message ||
    typeof message.id !== "number" ||
    !message.data ||
    !message.models ||
    !message.models.lightgbm ||
    !message.models.xgboost
  ) {
    return;
  }
  try {
    // Models come from the main thread (loaded once for the Onset card), so the
    // worker performs no network requests and the 16.8 MB bundle is fetched once.
    const history = buildOnsetHistory({ data: message.data, models: message.models });
    scope.postMessage({ id: message.id, ok: true, history });
  } catch (error) {
    scope.postMessage({
      id: message.id,
      ok: false,
      error: error instanceof Error ? error.message : "Verlauf im Worker fehlgeschlagen.",
    });
  }
};
