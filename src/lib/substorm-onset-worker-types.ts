import type { OnsetLiveData } from "./substorm-onset.ts";
import type { OnsetHistoryResult } from "./substorm-onset-history.ts";
import type { OnsetModelSet } from "./substorm-onset-models.ts";

export interface OnsetHistoryWorkerRequest {
  id: number;
  data: OnsetLiveData;
  /** Already parsed in the main thread; avoids downloading the model bundle a second time. */
  models: OnsetModelSet;
}

export type OnsetHistoryWorkerResponse =
  | { id: number; ok: true; history: OnsetHistoryResult }
  | { id: number; ok: false; error: string };
