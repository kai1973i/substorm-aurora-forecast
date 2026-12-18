/**
 * Feldstein-Starkov auroral oval (Starkov 1994a,b).
 *
 * Coefficients: Sigernes et al. (2011), J. Space Weather Space Clim. 1, A03,
 * Appendix A. Formulas (2) and (3):
 *   theta_m(t) = A_0m + A_1m cos[15(t + a_1m)]
 *              + A_2m cos[15(2t + a_2m)] + A_3m cos[15(3t + a_3m)]
 * with corrected geomagnetic colatitude theta in degrees, magnetic local time
 * t in hours, and each coefficient A_im / a_im a cubic polynomial in
 * log10|AL| (AL in nT).
 *
 * Boundaries: m = 0 poleward edge, m = 1 equatorward edge of the auroral oval,
 * m = 2 equatorward edge of the diffuse aurora. Results are for the northern
 * hemisphere (MLAT = 90 - theta); the southern hemisphere is the mirror image.
 *
 * Input is |AL|. The fit covers Kp 0-9, which Starkov (1994b) maps to
 * |AL| = 18-650 nT; values outside this range are clipped.
 */

export type OvalBoundary = 0 | 1 | 2;

export const STARKOV_AL_MIN = 18;
export const STARKOV_AL_MAX = 650;

/**
 * Rows: powers of log10|AL| (0..3).
 * Columns: A_0m, A_1m, A_2m, A_3m, a_1m, a_2m, a_3m (amplitudes in degrees,
 * phases in hours). Values from Sigernes et al. (2011), Appendix A.
 */
const STARKOV_COEFFICIENTS: Record<OvalBoundary, number[][]> = {
  0: [
    [-0.07, -10.06, -4.44, -3.77, -6.61, 6.37, -4.48],
    [24.54, 19.83, 7.47, 7.9, 10.17, -1.1, 10.16],
    [-12.53, -9.33, -3.01, -4.73, -5.8, 0.34, -5.87],
    [2.15, 1.24, 0.25, 0.91, 1.19, -0.38, 0.98],
  ],
  1: [
    [1.61, -9.59, -12.07, -6.56, -2.22, -23.98, -20.07],
    [23.21, 17.78, 17.49, 11.44, 1.5, 42.79, 36.67],
    [-10.97, -7.2, -7.96, -6.73, -0.58, -26.96, -24.2],
    [2.03, 0.96, 1.15, 1.31, 0.08, 5.56, 5.11],
  ],
  2: [
    [3.44, -2.41, -0.74, -2.12, -1.68, 8.69, 8.61],
    [29.77, 7.89, 3.94, 3.24, -2.48, -20.73, -5.34],
    [-16.38, -4.32, -3.09, -1.67, 1.58, 13.03, -1.36],
    [3.35, 0.87, 0.72, 0.31, -0.28, -2.14, 0.76],
  ],
};


/** Corrected geomagnetic latitude [deg north] of one oval boundary. */
export function starkovBoundaryLatitude(
  alAbs: number,
  mltHours: number,
  boundary: OvalBoundary,
): number {
  const used = Math.min(STARKOV_AL_MAX, Math.max(STARKOV_AL_MIN, Math.abs(alAbs)));
  const l = Math.log10(used);
  const l2 = l * l;
  const l3 = l2 * l;
  const rows = STARKOV_COEFFICIENTS[boundary];
  const value = (col: number) =>
    rows[0][col] + rows[1][col] * l + rows[2][col] * l2 + rows[3][col] * l3;

  const a0 = value(0);
  const a1 = value(1);
  const a2 = value(2);
  const a3 = value(3);
  const p1 = value(4);
  const p2 = value(5);
  const p3 = value(6);

  const rad = Math.PI / 180;
  const colatitude =
    a0 +
    a1 * Math.cos(15 * (mltHours + p1) * rad) +
    a2 * Math.cos(15 * (2 * mltHours + p2) * rad) +
    a3 * Math.cos(15 * (3 * mltHours + p3) * rad);
  return 90 - colatitude;
}

export interface OvalSector {
  /** Magnetic local time in hours (0 = midnight, 12 = noon). */
  mlt: number;
  polewardLat: number;
  equatorwardLat: number;
  diffuseLat: number;
}

export interface AuroralOval {
  /** Signed AL used as input (WINDMI model AL), nT. */
  inputAl: number;
  /** |AL| after clipping to the model range, nT. */
  usedAl: number;
  /** True if |inputAl| was outside STARKOV_AL_MIN..STARKOV_AL_MAX. */
  clamped: boolean;
  /** MLT grid in hours, 0..24 inclusive. */
  mlt: number[];
  polewardLat: number[];
  equatorwardLat: number[];
  diffuseLat: number[];
  sectors: OvalSector[];
  /** Highest latitude of the poleward boundary (quiet-time nightside). */
  latMax: number;
  /** Lowest latitude of the equatorward boundary. */
  latMin: number;
}

export const OVAL_MLT_STEP_HOURS = 0.25;

function round2(x: number): number {
  return +x.toFixed(2);
}

/**
 * Compute the Feldstein-Starkov oval for a given AL value.
 * Returns null if AL is not finite.
 */
export function predictAuroralOval(alSigned: number): AuroralOval | null {
  if (!Number.isFinite(alSigned)) return null;

  const rawAbs = Math.abs(alSigned);
  const usedAl = Math.min(STARKOV_AL_MAX, Math.max(STARKOV_AL_MIN, rawAbs));
  const clamped = rawAbs < STARKOV_AL_MIN || rawAbs > STARKOV_AL_MAX;

  const mlt: number[] = [];
  const polewardLat: number[] = [];
  const equatorwardLat: number[] = [];
  const diffuseLat: number[] = [];

  const steps = Math.round(24 / OVAL_MLT_STEP_HOURS);
  for (let i = 0; i <= steps; i++) {
    const t = i * OVAL_MLT_STEP_HOURS;
    mlt.push(t);
    polewardLat.push(round2(starkovBoundaryLatitude(usedAl, t, 0)));
    equatorwardLat.push(round2(starkovBoundaryLatitude(usedAl, t, 1)));
    diffuseLat.push(round2(starkovBoundaryLatitude(usedAl, t, 2)));
  }

  const sectors: OvalSector[] = [0, 6, 12, 18].map((t) => ({
    mlt: t,
    polewardLat: round2(starkovBoundaryLatitude(usedAl, t, 0)),
    equatorwardLat: round2(starkovBoundaryLatitude(usedAl, t, 1)),
    diffuseLat: round2(starkovBoundaryLatitude(usedAl, t, 2)),
  }));

  return {
    inputAl: +alSigned.toFixed(2),
    usedAl: +usedAl.toFixed(1),
    clamped,
    mlt,
    polewardLat,
    equatorwardLat,
    diffuseLat,
    sectors,
    latMax: Math.max(...polewardLat),
    latMin: Math.min(...diffuseLat),
  };
}
