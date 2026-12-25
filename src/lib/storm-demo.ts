/**
 * Derivation helpers for the "Beispiele" (demo) tab.
 *
 * The two walkthroughs read the public storm archive (public/data/storms/*.json,
 * built by scripts/build-storm-replay.mts). Values are taken from the archive as-is;
 * the models are not refitted and nothing is interpolated.
 */

export type StormDemoGrade = "G3" | "G4";

export interface StormDemoConfig {
  slug: string;
  grade: StormDemoGrade;
  /** Label for jump links and cards. */
  label: string;
  /** Plain-language summary above the numbers. */
  intro: string;
  /** One takeaway sentence ("Merksatz"). */
  lesson: string;
}

export const STORM_DEMOS: readonly StormDemoConfig[] = [
  {
    slug: "2024-10-06",
    grade: "G3",
    label: "G3 · 6.–8. Oktober 2024",
    intro:
      "Ein starker Sturm über mehrere Tage. Die 60-Minuten-Wahrscheinlichkeit warnt deutlich vor dem gezeigten Onset; WINDMI trifft die beobachtete AL-Schwankung brauchbar.",
    lesson:
      "WINDMI bildet die AL-Schwankung hier brauchbar ab. Der Vergleich von Trefferquote und Basisrate zeigt: Ein Alarm allein ist kein Beweis für einen Onset.",
  },
  {
    slug: "2024-10-10",
    grade: "G4",
    label: "G4 · 10.–11. Oktober 2024",
    intro:
      "Ein schwerer Sturm mit sehr schnellem Sonnenwind und starkem Süd-Bz. Die Wahrscheinlichkeit springt auf 100 %; WINDMI überschätzt dagegen die Stärke.",
    lesson:
      "WINDMI wird bei diesem starken Sturm unzuverlässig und überschätzt die Stärke. Die Onset-Wahrscheinlichkeit trennt ruhige und aktive Phasen trotzdem gut.",
  },
] as const;

export interface StormDemoOnsetEvent {
  time: number;
  detected: boolean;
  alertLeadMin: number | null;
  maxProbBefore: number | null;
}

export interface StormDemoProbSummary {
  n: number;
  baseRate: number | null;
  auc: number | null;
  brier: number | null;
  threshold: number;
  onsets: number;
  hits: number;
  hitRate: number | null;
  leadMedianMin: number | null;
  alertSamples: number;
  alertEpisodes: number;
  falseAlertEpisodes: number;
  falseAlertEpisodesPerDay: number | null;
  alertHours: number | null;
}

export interface StormDemoAlSummary {
  n: number;
  meanObs?: number | null;
  meanModel?: number | null;
  minObs: number | null;
  minModel: number | null;
  arv: number | null;
  cor: number | null;
  rmse: number | null;
}

/** Subset of a public/data/storms/<slug>.json file used by the demo tab. */
export interface StormDemoSource {
  slug: string;
  title: string;
  dateLabel: string;
  level: string;
  kpMax: number;
  kpMaxNotation: string;
  dstMin: number | null;
  window: { start: string; end: string; stepMinutes: number };
  data: { solarWind: string; al: string; dst: string; kp: string; note: string };
  summary: {
    al: StormDemoAlSummary;
    prob: StormDemoProbSummary | null;
    kpMax: number;
    kpMaxNotation: string;
    dstMin: number | null;
    onsets: number;
  };
  onsetEvents: StormDemoOnsetEvent[];
  series: {
    times: number[];
    by: (number | null)[];
    bz: (number | null)[];
    v: (number | null)[];
    n: (number | null)[];
    alObs: (number | null)[];
    alModel: (number | null)[];
    prob: (number | null)[];
  };
}

export interface StormDemoPoint {
  value: number;
  ms: number;
}

export interface StormDemoFocus {
  timeMs: number;
  alertLeadMin: number | null;
  /** maxProbBefore stored in the archive for this onset (0..1). */
  archiveMaxProb: number | null;
  /** Largest probability in the 60 minutes before the onset, taken from the series. */
  maxProb: number | null;
  maxProbMs: number | null;
  probAtOnset: number | null;
  probAtOnsetMs: number | null;
  /** Start of the contiguous run at or above the threshold that contains maxProb. */
  alertStartMs: number | null;
}

export interface StormDemoFacts {
  slug: string;
  grade: StormDemoGrade;
  title: string;
  dateLabel: string;
  kpMaxNotation: string;
  dstMin: number | null;
  windowStartMs: number;
  windowEndMs: number;
  sourceNotes: StormDemoSource["data"];
  observedOnsets: number;
  focusOnset: StormDemoFocus | null;
  solarWind: { bzMin: StormDemoPoint | null; vMax: StormDemoPoint | null };
  al: {
    minObs: StormDemoPoint | null;
    minModel: StormDemoPoint | null;
    arv: number | null;
    cor: number | null;
    rmse: number | null;
    n: number | null;
  };
  prob: {
    peak: StormDemoPoint | null;
    baseRate: number | null;
    auc: number | null;
    brier: number | null;
    threshold: number;
    onsets: number;
    hits: number;
    hitRate: number | null;
    alertHours: number | null;
    alertEpisodes: number | null;
    falseAlertEpisodesPerDay: number | null;
    n: number | null;
  };
  /** Hit rate minus base rate (fraction, can be negative). */
  lift: number | null;
  /** Probability chart around the focus onset: 3 h before to 2 h after. */
  focusChart: {
    times: number[];
    probPct: (number | null)[];
    thresholdPct: (number | null)[];
  };
}

const FOCUS_BEFORE_MS = 3 * 60 * 60_000;
const FOCUS_AFTER_MS = 2 * 60 * 60_000;
const ALERT_WINDOW_MS = 60 * 60_000;
const MAX_SAMPLE_AGE_MS = 15 * 60_000;

function finiteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function extremePoint(
  times: readonly number[],
  values: readonly (number | null)[],
  mode: "min" | "max",
): StormDemoPoint | null {
  let best: StormDemoPoint | null = null;
  const n = Math.min(times.length, values.length);
  for (let i = 0; i < n; i++) {
    const value = values[i];
    const ms = times[i];
    if (!finiteNumber(value) || !finiteNumber(ms)) continue;
    if (best === null || (mode === "min" ? value < best.value : value > best.value)) {
      best = { value, ms };
    }
  }
  return best;
}

/** Last finite sample at or before `ms`; null if it is older than maxAgeMs. */
function valueAtOrBefore(
  times: readonly number[],
  values: readonly (number | null)[],
  ms: number,
  maxAgeMs = MAX_SAMPLE_AGE_MS,
): StormDemoPoint | null {
  let best: StormDemoPoint | null = null;
  const n = Math.min(times.length, values.length);
  for (let i = 0; i < n; i++) {
    if (times[i] > ms) break;
    const value = values[i];
    if (finiteNumber(value)) best = { value, ms: times[i] };
  }
  if (best === null || ms - best.ms > maxAgeMs) return null;
  return best;
}

/**
 * Derive all demo facts from one archived storm file. The focus onset is the detected
 * onset with the largest probability in the 60 minutes before it (earliest on ties).
 */
export function deriveStormDemo(
  config: StormDemoConfig,
  source: StormDemoSource,
): StormDemoFacts {
  const times = source.series.times;
  const probabilities = source.series.prob;
  const probSummary = source.summary.prob;
  const threshold = finiteNumber(probSummary?.threshold) ? probSummary.threshold : 0.5;

  const candidates = source.onsetEvents
    .filter(
      (event) =>
        event.detected && finiteNumber(event.time) && finiteNumber(event.maxProbBefore),
    )
    .slice()
    .sort(
      (a, b) =>
        (b.maxProbBefore as number) - (a.maxProbBefore as number) || a.time - b.time,
    );
  const focusEvent = candidates[0] ?? null;

  let focusOnset: StormDemoFocus | null = null;
  if (focusEvent) {
    const t = focusEvent.time;
    const alertFrom = t - ALERT_WINDOW_MS;
    const n = Math.min(times.length, probabilities.length);
    let maxProb: StormDemoPoint | null = null;
    let maxIdx = -1;
    for (let i = 0; i < n; i++) {
      const ms = times[i];
      if (ms < alertFrom) continue;
      if (ms >= t) break;
      const value = probabilities[i];
      if (!finiteNumber(value) || !finiteNumber(ms)) continue;
      if (maxProb === null || value > maxProb.value) {
        maxProb = { value, ms };
        maxIdx = i;
      }
    }
    let alertStartMs: number | null = null;
    if (maxIdx >= 0) {
      let start = maxIdx;
      while (start > 0) {
        const previous = probabilities[start - 1];
        const previousMs = times[start - 1];
        if (!finiteNumber(previous) || !finiteNumber(previousMs) || previous < threshold) break;
        start -= 1;
      }
      alertStartMs = finiteNumber(times[start]) ? times[start] : null;
    }
    const atOnset = valueAtOrBefore(times, probabilities, t);
    focusOnset = {
      timeMs: t,
      alertLeadMin: focusEvent.alertLeadMin ?? null,
      archiveMaxProb: focusEvent.maxProbBefore ?? null,
      maxProb: maxProb?.value ?? focusEvent.maxProbBefore ?? null,
      maxProbMs: maxProb?.ms ?? null,
      probAtOnset: atOnset?.value ?? null,
      probAtOnsetMs: atOnset?.ms ?? null,
      alertStartMs,
    };
  }

  const focusChart: StormDemoFacts["focusChart"] = {
    times: [],
    probPct: [],
    thresholdPct: [],
  };
  if (focusEvent) {
    const from = focusEvent.time - FOCUS_BEFORE_MS;
    const to = focusEvent.time + FOCUS_AFTER_MS;
    const n = Math.min(times.length, probabilities.length);
    for (let i = 0; i < n; i++) {
      const ms = times[i];
      if (!finiteNumber(ms) || ms < from || ms > to) continue;
      const value = probabilities[i];
      focusChart.times.push(ms);
      focusChart.probPct.push(finiteNumber(value) ? +(value * 100).toFixed(1) : null);
      focusChart.thresholdPct.push(finiteNumber(value) ? +(threshold * 100).toFixed(1) : null);
    }
  }

  const hitRate = probSummary?.hitRate ?? null;
  const baseRate = probSummary?.baseRate ?? null;
  return {
    slug: config.slug,
    grade: config.grade,
    title: source.title,
    dateLabel: source.dateLabel,
    kpMaxNotation: source.kpMaxNotation,
    dstMin: source.dstMin ?? null,
    windowStartMs: Date.parse(source.window.start),
    windowEndMs: Date.parse(source.window.end),
    sourceNotes: source.data,
    observedOnsets: source.onsetEvents.length,
    focusOnset,
    solarWind: {
      bzMin: extremePoint(times, source.series.bz, "min"),
      vMax: extremePoint(times, source.series.v, "max"),
    },
    al: {
      minObs: extremePoint(times, source.series.alObs, "min"),
      minModel: extremePoint(times, source.series.alModel, "min"),
      arv: source.summary.al.arv ?? null,
      cor: source.summary.al.cor ?? null,
      rmse: source.summary.al.rmse ?? null,
      n: source.summary.al.n ?? null,
    },
    prob: {
      peak: extremePoint(times, probabilities, "max"),
      baseRate,
      auc: probSummary?.auc ?? null,
      brier: probSummary?.brier ?? null,
      threshold,
      onsets: probSummary?.onsets ?? 0,
      hits: probSummary?.hits ?? 0,
      hitRate,
      alertHours: probSummary?.alertHours ?? null,
      alertEpisodes: probSummary?.alertEpisodes ?? null,
      falseAlertEpisodesPerDay: probSummary?.falseAlertEpisodesPerDay ?? null,
      n: probSummary?.n ?? null,
    },
    lift: finiteNumber(hitRate) && finiteNumber(baseRate) ? hitRate - baseRate : null,
    focusChart,
  };
}
