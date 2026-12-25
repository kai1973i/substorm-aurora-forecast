/**
 * Corrected geomagnetic coordinates (CGM) for the selected location.
 *
 * Pure functions only, no network. CGM latitude is interpolated from a compact
 * lookup table generated with NASA OMNIWeb (GEO -> CGM, IGRF-14, epoch 2025,
 * altitude 110 km): geocentric latitude 20..90 deg (and -90..-20 deg) in
 * 2.5-degree steps, longitude 0..359 in 5-degree steps. The table has no values
 * for |latitude| < 20 deg; callers fall back to the dipole approximation there.
 *
 * CGM MLT is the signed angle around the CGM pole (great-circle meridian
 * through the point and the CGM pole) between the subsolar meridian and the
 * local meridian, with 12 MLT facing the Sun. Pole (2025, 110 km):
 * 83.71 deg N, 276.51 deg E (NASA OMNIWeb).
 */
import rawGrid from "./cgm-grid.ts";

export const CGM_EPOCH_YEAR = 2025;
export const CGM_ALTITUDE_KM = 110;
/** North CGM pole for epoch 2025 at 110 km (NASA OMNIWeb). */
export const CGM_POLE_LAT_DEG = 83.71;
export const CGM_POLE_LON_DEG = 276.51;

const DEG = Math.PI / 180;
const WGS84_A_KM = 6378.137;
const WGS84_E2 = 6.69437999014e-3;

interface CgmGrid {
  epochYear: number;
  altitudeKm: number;
  unitDeg: number;
  longitudeStartDeg: number;
  longitudeStepDeg: number;
  longitudeCount: number;
  latitudeStepDeg: number;
  north: { startLatDeg: number; count: number; rows: number[][] };
  south: { startLatDeg: number; count: number; rows: number[][] };
}

const GRID = rawGrid as unknown as CgmGrid;

export interface UnitVector {
  x: number;
  y: number;
  z: number;
}

export interface GeocentricPoint {
  /** Geocentric (spherical) latitude in degrees. */
  latDeg: number;
  /** Geocentric longitude in degrees east. */
  lonDeg: number;
  /** Unit vector in Earth-centred Earth-fixed coordinates. */
  vector: UnitVector;
}

/** Unit vector for a geocentric spherical direction. */
export function sphericalUnitVector(latDeg: number, lonDeg: number): UnitVector {
  const lat = latDeg * DEG;
  const lon = lonDeg * DEG;
  const cosLat = Math.cos(lat);
  return {
    x: cosLat * Math.cos(lon),
    y: cosLat * Math.sin(lon),
    z: Math.sin(lat),
  };
}

/**
 * Convert WGS84 geodetic coordinates at the given altitude (default 110 km,
 * typical aurora altitude) to geocentric latitude/longitude and a unit vector.
 */
export function geodeticToGeocentric(
  latDeg: number,
  lonDeg: number,
  altKm = CGM_ALTITUDE_KM,
): GeocentricPoint | null {
  if (
    !Number.isFinite(latDeg) ||
    !Number.isFinite(lonDeg) ||
    !Number.isFinite(altKm) ||
    Math.abs(latDeg) > 90 ||
    Math.abs(lonDeg) > 180
  ) {
    return null;
  }
  const lat = latDeg * DEG;
  const lon = lonDeg * DEG;
  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const n = WGS84_A_KM / Math.sqrt(1 - WGS84_E2 * sinLat * sinLat);
  const x = (n + altKm) * cosLat * Math.cos(lon);
  const y = (n + altKm) * cosLat * Math.sin(lon);
  const z = (n * (1 - WGS84_E2) + altKm) * sinLat;
  const r = Math.hypot(x, y, z);
  return {
    latDeg: Math.asin(z / r) / DEG,
    lonDeg: Math.atan2(y, x) / DEG,
    vector: { x: x / r, y: y / r, z: z / r },
  };
}

function interpolateRow(
  rows: number[][],
  startLatDeg: number,
  count: number,
  latDeg: number,
  lonDeg: number,
): number | null {
  const maxLatDeg = startLatDeg + (count - 1) * GRID.latitudeStepDeg;
  if (latDeg < Math.min(startLatDeg, maxLatDeg) || latDeg > Math.max(startLatDeg, maxLatDeg)) {
    return null;
  }
  const latIndex = (latDeg - startLatDeg) / GRID.latitudeStepDeg;
  const i0 = Math.max(0, Math.min(count - 2, Math.floor(latIndex)));
  const i1 = i0 + 1;
  const t = Math.max(0, Math.min(1, latIndex - i0));

  const lon = (((lonDeg - GRID.longitudeStartDeg) % 360) + 360) % 360;
  const lonIndex = lon / GRID.longitudeStepDeg;
  const j0 = Math.floor(lonIndex) % GRID.longitudeCount;
  const j1 = (j0 + 1) % GRID.longitudeCount;
  const u = lonIndex - Math.floor(lonIndex);

  const row0 = rows[i0];
  const row1 = rows[i1];
  const v00 = row0[j0] * GRID.unitDeg;
  const v01 = row0[j1] * GRID.unitDeg;
  const v10 = row1[j0] * GRID.unitDeg;
  const v11 = row1[j1] * GRID.unitDeg;
  const value = (v00 * (1 - u) + v01 * u) * (1 - t) + (v10 * (1 - u) + v11 * u) * t;
  return +value.toFixed(2);
}

/**
 * CGM latitude of a WGS84 position at 110 km, interpolated from the epoch-2025
 * table. Returns null for invalid input or |geographic latitude| < 20 deg
 * (outside the NASA OMNIWeb CGM range).
 */
export function cgmLatitudeDeg(latDeg: number, lonDeg: number): number | null {
  const point = geodeticToGeocentric(latDeg, lonDeg, GRID.altitudeKm);
  if (!point) return null;
  if (point.latDeg >= 0) {
    return interpolateRow(
      GRID.north.rows,
      GRID.north.startLatDeg,
      GRID.north.count,
      point.latDeg,
      point.lonDeg,
    );
  }
  return interpolateRow(
    GRID.south.rows,
    GRID.south.startLatDeg,
    GRID.south.count,
    point.latDeg,
    point.lonDeg,
  );
}

/**
 * Magnetic local time (0..24 h) around a pole (CGM or dipole): signed angle
 * around the pole between the subsolar meridian and the local meridian,
 * 12 MLT facing the Sun. Returns null for invalid input or a point at the pole.
 */
export function mltHoursAtPoint(
  point: UnitVector,
  poleLatDeg: number,
  poleLonDeg: number,
  sunDeclDeg: number,
  subsolarLonDeg: number,
): number | null {
  if (
    ![point.x, point.y, point.z, poleLatDeg, poleLonDeg, sunDeclDeg, subsolarLonDeg].every(
      (value) => Number.isFinite(value),
    )
  ) {
    return null;
  }
  const pole = sphericalUnitVector(poleLatDeg, poleLonDeg);
  const sun = sphericalUnitVector(sunDeclDeg, subsolarLonDeg);

  const dot = (a: UnitVector, b: UnitVector) => a.x * b.x + a.y * b.y + a.z * b.z;
  const pc = dot(point, pole);
  const sc = dot(sun, pole);
  const pp = { x: point.x - pc * pole.x, y: point.y - pc * pole.y, z: point.z - pc * pole.z };
  const sp = { x: sun.x - sc * pole.x, y: sun.y - sc * pole.y, z: sun.z - sc * pole.z };
  const ppn = Math.hypot(pp.x, pp.y, pp.z);
  const spn = Math.hypot(sp.x, sp.y, sp.z);
  if (ppn < 1e-12 || spn < 1e-12) return null;
  const ppu = { x: pp.x / ppn, y: pp.y / ppn, z: pp.z / ppn };
  const spu = { x: sp.x / spn, y: sp.y / spn, z: sp.z / spn };

  const cross: UnitVector = {
    x: spu.y * ppu.z - spu.z * ppu.y,
    y: spu.z * ppu.x - spu.x * ppu.z,
    z: spu.x * ppu.y - spu.y * ppu.x,
  };
  const angleDeg = Math.atan2(dot(cross, pole), dot(spu, ppu)) / DEG;
  return (((12 + angleDeg / 15) % 24) + 24) % 24;
}
