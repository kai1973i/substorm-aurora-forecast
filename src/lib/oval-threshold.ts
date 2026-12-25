/**
 * Reverse Feldstein-Starkov lookup: which |AL| would make the diffuse aurora or
 * the main oval reach a fixed location at its current MLT?
 *
 * Pure approximation built on the existing northern-hemisphere oval model. The
 * scan steps through the model range 18..650 nT and records the first |AL| at
 * which the site lies between the equatorward edge and the poleward edge
 * (main oval) or at or poleward of the diffuse edge (diffuse light). Because the
 * poleward edge is not monotonic everywhere, the scan is used instead of
 * bisection. No new forecast and no new data source.
 */
import {
  STARKOV_AL_MAX,
  STARKOV_AL_MIN,
  starkovBoundaryLatitude,
} from "./auroral-oval.ts";

export type OvalReachState = "at_min" | "from" | "beyond";

export interface OvalReachThreshold {
  state: OvalReachState;
  /** First |AL| in nT (integer step) that reaches the region; null beyond the model range. */
  alNt: number | null;
}

export interface OvalReachResult {
  diffuse: OvalReachThreshold;
  main: OvalReachThreshold;
  /** Geomagnetic latitude (CGM, or dipole fallback) used for the scan. */
  gmLat: number;
  /** Normalised magnetic local time in hours, 0 <= MLT < 24. */
  mltHours: number;
}

export interface OvalReachInput {
  /** Geographic latitude; negative means southern hemisphere (no northern oval statement). */
  lat: number;
  gmLat: number;
  mlt: number;
}

const EPS = 1e-9;

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function thresholdFrom(al: number | null): OvalReachThreshold {
  if (al === null) return { state: "beyond", alNt: null };
  return { state: al <= STARKOV_AL_MIN ? "at_min" : "from", alNt: al };
}

/**
 * Compute the model-AL thresholds for a site. Returns null for invalid inputs,
 * the southern hemisphere or a negative geomagnetic latitude (the oval model is
 * for the northern hemisphere only).
 */
export function computeOvalReach(input: OvalReachInput): OvalReachResult | null {
  if (!finite(input.lat) || !finite(input.gmLat) || !finite(input.mlt)) return null;
  if (input.lat < -90 || input.lat > 90) return null;
  if (input.lat < 0 || input.gmLat < 0) return null;

  const mlt = ((input.mlt % 24) + 24) % 24;
  const gmLat = input.gmLat;
  let diffuseAl: number | null = null;
  let mainAl: number | null = null;

  for (let al = STARKOV_AL_MIN; al <= STARKOV_AL_MAX; al++) {
    const polewardLat = starkovBoundaryLatitude(al, mlt, 0);
    if (gmLat > polewardLat + EPS) continue; // poleward of the oval at this AL
    const equatorwardLat = starkovBoundaryLatitude(al, mlt, 1);
    const diffuseLat = starkovBoundaryLatitude(al, mlt, 2);
    if (diffuseAl === null && gmLat >= diffuseLat - EPS) diffuseAl = al;
    if (mainAl === null && gmLat >= equatorwardLat - EPS) mainAl = al;
    if (diffuseAl !== null && mainAl !== null) break;
  }

  return {
    diffuse: thresholdFrom(diffuseAl),
    main: thresholdFrom(mainAl),
    gmLat,
    mltHours: Math.round(mlt * 100) / 100,
  };
}

function de(value: number, digits: number): string {
  return value.toLocaleString("de-DE", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** Model-AL is a statistical approximation; round thresholds to 5 nT (at least 20 nT). */
function roundedAl(alNt: number): number {
  return Math.max(20, Math.round(alNt / 5) * 5);
}

function compactThreshold(threshold: OvalReachThreshold): string {
  if (threshold.state === "at_min") return `schon bei ${STARKOV_AL_MIN} nT`;
  if (threshold.state === "from" && threshold.alNt !== null) {
    return `ab ca. ${de(roundedAl(threshold.alNt), 0)} nT`;
  }
  return `nicht bis ${STARKOV_AL_MAX} nT`;
}

function longThreshold(threshold: OvalReachThreshold): string {
  if (threshold.state === "at_min") {
    return `schon bei ruhiger Lage (${STARKOV_AL_MIN} nT |AL|)`;
  }
  if (threshold.state === "from" && threshold.alNt !== null) {
    return `ab ca. ${de(roundedAl(threshold.alNt), 0)} nT |AL|`;
  }
  return `auch bei ${STARKOV_AL_MAX} nT |AL| (Modellgrenze) nicht erreicht`;
}

/** One-line summary for the quick status. */
export function formatOvalReachCompact(result: OvalReachResult): string {
  return (
    `Schwelle (Näherung, MLT ${de(result.mltHours, 1)} h): ` +
    `diffus ${compactThreshold(result.diffuse)} · Hauptoval ${compactThreshold(result.main)} |AL|`
  );
}

/** Longer sentence for the oval card, optionally with the current |AL|. */
export function formatOvalReachLong(
  result: OvalReachResult,
  currentAlAbsNt: number | null = null,
): string {
  const current =
    finite(currentAlAbsNt) && currentAlAbsNt >= 0
      ? ` Aktuell: ${de(currentAlAbsNt, 0)} nT |AL|.`
      : "";
  const mltText = de(result.mltHours, 1);
  if (result.diffuse.state === "beyond" && result.main.state === "beyond") {
    return (
      `Oval-Schwelle für Ihren Ort (Näherung bei jetziger MLT ${mltText} h): ` +
      `Weder diffuses Licht noch Hauptoval werden bis ${STARKOV_AL_MAX} nT |AL| (Modellgrenze) erreicht.${current}`
    );
  }
  return (
    `Oval-Schwelle für Ihren Ort (Näherung bei jetziger MLT ${mltText} h): ` +
    `diffuses Licht ${longThreshold(result.diffuse)}; Hauptoval ${longThreshold(result.main)}.${current}`
  );
}
