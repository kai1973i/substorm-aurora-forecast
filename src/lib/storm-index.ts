/**
 * Server-side reader for the storm counter-check index
 * (public/data/storms/index.json, written by scripts/build-storm-replay.mts).
 * Only import this from server components; it uses node:fs at build time.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface StormSummary {
  slug: string;
  title: string;
  dateLabel: string;
  level: "G1" | "G2" | "G3" | "G4" | "G5";
  kpMax: number;
  kpMaxNotation: string;
  highSlots: number;
  stormHours: number;
  dstMin: number | null;
  alMinObs: number | null;
  alMinModel: number | null;
  arv: number | null;
  cor: number | null;
  rmse: number | null;
  auc: number | null;
  brier: number | null;
  baseRate: number | null;
  onsets: number;
  hits: number;
  hitRate: number | null;
  alertHours: number | null;
  falseAlertEpisodesPerDay: number | null;
  leadMedianMin: number | null;
}

export interface StormsIndex {
  generatedAt: string;
  title: string;
  selection: string;
  method: {
    windmi: string;
    probabilistic: string;
    solarWind: string;
    caveat: string;
  };
  skipped?: { slug: string; reason: string }[];
  aliases?: { from: string; to: string }[];
  storms: StormSummary[];
}

export function readStormsIndex(): StormsIndex {
  return JSON.parse(
    readFileSync(join(process.cwd(), "public/data/storms/index.json"), "utf8"),
  ) as StormsIndex;
}
