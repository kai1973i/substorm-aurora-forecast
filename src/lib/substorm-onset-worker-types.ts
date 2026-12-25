import type { OnsetLiveData } from "./substorm-onset.ts";
import type { OnsetHistoryResult } from "./substorm-onset-history.ts";

export interface OnsetHistoryWorkerRequest {
  id: number;
  data: OnsetLiveData;
  modelsUrl: string;
}

export type OnsetHistoryWorkerResponse =
  | { id: number; ok: true; history: OnsetHistoryResult }
  | { id: number; ok: false; error: string };
