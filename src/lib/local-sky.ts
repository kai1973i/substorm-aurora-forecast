/**
 * Local sky geometry for the "Lokale Sichtbarkeit" card, the outdoor quick status
 * and the photography windows. Pure functions only: no React, no fetch.
 * Geomagnetic latitude and MLT use corrected geomagnetic coordinates (CGM,
 * epoch 2025, 110 km; see cgm.ts) for the northern hemisphere from 20° N, so
 * they match the CGM oval. Outside that range a dipole approximation is used
 * (pole 80.85° N, 72.76° W) and the result says so (coordSystem). Sun and Moon
 * positions are standard low-precision approximations.
 */
import {
  CGM_ALTITUDE_KM,
  CGM_POLE_LAT_DEG,
  CGM_POLE_LON_DEG,
  cgmLatitudeDeg,
  geodeticToGeocentric,
  mltHoursAtPoint,
} from "./cgm.ts";

const DEG = Math.PI / 180;
export const GEOMAG_POLE_LAT_DEG = 80.85;
export const GEOMAG_POLE_LON_DEG = -72.76;
const POLE_LAT = GEOMAG_POLE_LAT_DEG * DEG;
const POLE_LON = GEOMAG_POLE_LON_DEG * DEG;

/** Sun altitude below this value (degrees) counts as dark enough to see aurora. */
export const DARK_SUN_ALT_DEG = -6;
/** Sun altitude below this value (degrees) is astronomical darkness (no twilight). */
export const ASTRONOMICAL_DARK_SUN_ALT_DEG = -18;

export interface SkyOvalSector {
  mlt: number;
  /** Poleward oval boundary (optional; older callers only provide the other boundaries). */
  polewardLat?: number;
  equatorwardLat: number;
  diffuseLat: number;
}

export interface SkyOval {
  sectors: SkyOvalSector[];
}

export interface LocalSkyResult {
  /** Geomagnetic latitude in degrees north (CGM for coordSystem "cgm", dipole otherwise). */
  gmLat: number;
  /** Magnetic local time in hours (0..24), same coordinate system as gmLat. */
  mlt: number;
  /** Coordinate system used for gmLat, mlt and the oval comparison. */
  coordSystem: "cgm" | "dipole";
  sunAlt: number;
  mainBoundary: number | null;
  diffuseBoundary: number | null;
  /** Poleward edge of the oval at the local MLT, if the oval provides it. */
  polewardBoundary: number | null;
}

export type MoonPhaseName =
  | "Neumond"
  | "zunehmende Sichel"
  | "zunehmender Halbmond"
  | "zunehmender Mond"
  | "Vollmond"
  | "abnehmender Mond"
  | "abnehmender Halbmond"
  | "abnehmende Sichel";

export interface MoonInfo {
  /** Geocentric altitude above the horizon in degrees. */
  altitudeDeg: number;
  /** Illuminated fraction of the lunar disk, 0..1. */
  illumination: number;
  /** Eastward elongation from the Sun in degrees, 0..360. */
  elongationDeg: number;
  phaseName: MoonPhaseName;
  waxing: boolean;
}

export function isValidCoordinates(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180
  );
}

function norm360(value: number): number {
  return ((value % 360) + 360) % 360;
}

function norm180(value: number): number {
  const x = norm360(value);
  return x > 180 ? x - 360 : x;
}

function geomagCoords(latDeg: number, lonDeg: number): { lat: number; relLon: number } {
  const lat = latDeg * DEG;
  const dLon = lonDeg * DEG - POLE_LON;
  const latM = Math.asin(
    Math.sin(lat) * Math.sin(POLE_LAT) +
      Math.cos(lat) * Math.cos(POLE_LAT) * Math.cos(dLon),
  );
  const relLon = Math.atan2(
    Math.cos(lat) * Math.sin(dLon),
    Math.sin(lat) * Math.cos(POLE_LAT) - Math.cos(lat) * Math.sin(POLE_LAT) * Math.cos(dLon),
  );
  return { lat: latM / DEG, relLon };
}

function dayOfYear(date: Date): number {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  return (date.getTime() - start) / 86_400_000;
}

function solarDeclinationRad(date: Date): number {
  return -23.44 * DEG * Math.cos((2 * Math.PI * (dayOfYear(date) + 10)) / 365.25);
}

/**
 * Equation of time in minutes (apparent solar time minus mean solar time),
 * low-precision approximation (about ±0.5 min). Used only for magnetic local time.
 */
export function equationOfTimeMinutes(nowMs: number): number {
  if (!Number.isFinite(nowMs)) return 0;
  const date = new Date(nowMs);
  const b = (2 * Math.PI * (dayOfYear(date) - 81)) / 364;
  return 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
}

/** Solar declination in degrees, same approximation as the solar altitude. */
export function solarDeclinationDeg(nowMs: number): number {
  if (!Number.isFinite(nowMs)) return 0;
  return solarDeclinationRad(new Date(nowMs)) / DEG;
}

function solarPosition(latDeg: number, lonDeg: number, date: Date): { alt: number; decl: number } {
  const decl = solarDeclinationRad(date);
  const hours = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  const hourAngle = (hours + lonDeg / 15 - 12) * 15 * DEG;
  const lat = latDeg * DEG;
  const sinAlt =
    Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(hourAngle);
  return { alt: Math.asin(Math.max(-1, Math.min(1, sinAlt))) / DEG, decl };
}

/** Approximate solar altitude in degrees (same formula as the previous LocalVisibility card). */
export function solarAltitudeDeg(latDeg: number, lonDeg: number, nowMs: number): number {
  return solarPosition(latDeg, lonDeg, new Date(nowMs)).alt;
}

/**
 * Initial great-circle bearing from a location to the geomagnetic (dipole) north pole,
 * in degrees clockwise from true north (0..360). Used as a coarse compass target.
 */
export function geomagneticPoleBearingDeg(
  latDeg: number,
  lonDeg: number,
  poleLatDeg = GEOMAG_POLE_LAT_DEG,
  poleLonDeg = GEOMAG_POLE_LON_DEG,
): number | null {
  if (
    !isValidCoordinates(latDeg, lonDeg) ||
    !Number.isFinite(poleLatDeg) ||
    !Number.isFinite(poleLonDeg) ||
    Math.abs(poleLatDeg) > 90
  ) {
    return null;
  }
  const lat1 = latDeg * DEG;
  const lat2 = poleLatDeg * DEG;
  const dLon = poleLonDeg * DEG - lonDeg * DEG;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return norm360(Math.atan2(y, x) / DEG);
}

export function moonPhaseName(elongationDeg: number): MoonPhaseName {
  const e = norm360(elongationDeg);
  if (e < 22.5 || e >= 337.5) return "Neumond";
  if (e < 67.5) return "zunehmende Sichel";
  if (e < 112.5) return "zunehmender Halbmond";
  if (e < 157.5) return "zunehmender Mond";
  if (e < 202.5) return "Vollmond";
  if (e < 247.5) return "abnehmender Mond";
  if (e < 292.5) return "abnehmender Halbmond";
  return "abnehmende Sichel";
}

/**
 * Low-precision Moon position and phase (orbital elements and main perturbations
 * following P. Schlyter's public "How to compute planetary positions", ~1° accuracy
 * for the altitude at mid latitudes; topocentric parallax and refraction are ignored).
 * Returns null for invalid inputs.
 */
export function moonInfo(latDeg: number, lonDeg: number, nowMs: number): MoonInfo | null {
  if (!isValidCoordinates(latDeg, lonDeg) || !Number.isFinite(nowMs)) return null;

  // Days since 2000 Jan 0.0 (1999-12-31 00:00 UTC) and UTC hours.
  const d = nowMs / 86_400_000 - 10956.0;
  const utHours = (((nowMs % 86_400_000) + 86_400_000) % 86_400_000) / 3_600_000;

  // Sun (for phase, sidereal time and perturbations).
  const sunW = 282.9404 + 4.70935e-5 * d;
  const sunE = 0.016709 - 1.151e-9 * d;
  const sunM = norm360(356.047 + 0.9856002585 * d);
  const sunMDeg = sunM;
  const sunMRad = sunM * DEG;
  const sunEccAnom =
    sunMRad + sunE * Math.sin(sunMRad) * (1 + sunE * Math.cos(sunMRad));
  const sunX = Math.cos(sunEccAnom) - sunE;
  const sunY = Math.sin(sunEccAnom) * Math.sqrt(1 - sunE * sunE);
  const sunTrueAnom = Math.atan2(sunY, sunX) / DEG;
  const sunLon = norm360(sunTrueAnom + sunW);

  // Moon orbital elements.
  const moonN = norm360(125.1228 - 0.0529538083 * d);
  const moonI = 5.1454;
  const moonW = norm360(318.0634 + 0.1643573223 * d);
  const moonA = 60.2666;
  const moonE = 0.0549;
  const moonM = norm360(115.3654 + 13.0649929509 * d);

  // Eccentric anomaly (two Newton-like steps are plenty for e = 0.0549).
  const moonMRad = moonM * DEG;
  let eccAnom = moonMRad + moonE * Math.sin(moonMRad) * (1 + moonE * Math.cos(moonMRad));
  for (let i = 0; i < 2; i++) {
    eccAnom -= (eccAnom - moonE * Math.sin(eccAnom) - moonMRad) / (1 - moonE * Math.cos(eccAnom));
  }
  const moonXv = moonA * (Math.cos(eccAnom) - moonE);
  const moonYv = moonA * Math.sqrt(1 - moonE * moonE) * Math.sin(eccAnom);
  const moonV = Math.atan2(moonYv, moonXv);
  const moonR = Math.hypot(moonXv, moonYv);

  const moonNRad = moonN * DEG;
  const moonIRad = moonI * DEG;
  const moonVw = moonV + moonW * DEG;
  const xh = moonR * (Math.cos(moonNRad) * Math.cos(moonVw) - Math.sin(moonNRad) * Math.sin(moonVw) * Math.cos(moonIRad));
  const yh = moonR * (Math.sin(moonNRad) * Math.cos(moonVw) + Math.cos(moonNRad) * Math.sin(moonVw) * Math.cos(moonIRad));
  const zh = moonR * Math.sin(moonVw) * Math.sin(moonIRad);
  let moonLon = Math.atan2(yh, xh) / DEG;
  let moonLat = Math.atan2(zh, Math.hypot(xh, yh)) / DEG;

  // Main lunar perturbations (degrees; arguments converted to radians).
  const Ms = sunMDeg * DEG;
  const Mm = moonM * DEG;
  const Ls = sunLon * DEG;
  const Lm = moonLon * DEG;
  const D = Lm - Ls;
  const F = Lm - moonNRad;
  moonLon +=
    -1.274 * Math.sin(Mm - 2 * D) +
    0.658 * Math.sin(2 * D) -
    0.186 * Math.sin(Ms) -
    0.059 * Math.sin(2 * Mm - 2 * D) -
    0.057 * Math.sin(Mm - 2 * D + Ms) +
    0.053 * Math.sin(Mm + 2 * D) +
    0.046 * Math.sin(2 * D - Ms) +
    0.041 * Math.sin(Mm - Ms) -
    0.035 * Math.sin(D) -
    0.031 * Math.sin(Mm + Ms) -
    0.015 * Math.sin(2 * F - 2 * D) +
    0.011 * Math.sin(Mm - 4 * D);
  moonLat +=
    -0.173 * Math.sin(F - 2 * D) -
    0.055 * Math.sin(Mm - F - 2 * D) -
    0.046 * Math.sin(Mm + F - 2 * D) +
    0.033 * Math.sin(F + 2 * D) +
    0.017 * Math.sin(2 * Mm + F);

  // Ecliptic to equatorial coordinates.
  const ecl = (23.4393 - 3.563e-7 * d) * DEG;
  const moonLonRad = moonLon * DEG;
  const moonLatRad = moonLat * DEG;
  const xe = Math.cos(moonLatRad) * Math.cos(moonLonRad);
  const ye = Math.cos(moonLatRad) * Math.sin(moonLonRad) * Math.cos(ecl) - Math.sin(moonLatRad) * Math.sin(ecl);
  const ze = Math.cos(moonLatRad) * Math.sin(moonLonRad) * Math.sin(ecl) + Math.sin(moonLatRad) * Math.cos(ecl);
  const ra = norm360(Math.atan2(ye, xe) / DEG);
  const dec = Math.atan2(ze, Math.hypot(xe, ye));

  // Local sidereal time: GMST0 = Sun longitude + 180°, plus UT and east longitude.
  const sidTime = sunLon + 180 + utHours * 15 + lonDeg;
  const ha = norm360(sidTime - ra) * DEG;
  const lat = latDeg * DEG;
  const sinAlt =
    Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha);
  const altitudeDeg = Math.asin(Math.max(-1, Math.min(1, sinAlt))) / DEG;

  const elongationDeg = norm360(moonLon - sunLon);
  const illumination = (1 - Math.cos(elongationDeg * DEG)) / 2;
  return {
    altitudeDeg,
    illumination,
    elongationDeg,
    phaseName: moonPhaseName(elongationDeg),
    waxing: elongationDeg < 180,
  };
}

function boundaryAtMlt(
  sectors: SkyOvalSector[],
  mlt: number,
  key: "polewardLat" | "equatorwardLat" | "diffuseLat",
): number | null {
  if (sectors.length === 0) return null;
  const pts = [...sectors].sort((a, b) => a.mlt - b.mlt);
  for (const p of pts) {
    if (typeof p[key] !== "number" || !Number.isFinite(p[key] as number)) return null;
  }
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const span = ((b.mlt - a.mlt + 24) % 24) || 24;
    const d = (mlt - a.mlt + 24) % 24;
    if (d <= span + 1e-9) {
      const w = span > 0 ? d / span : 0;
      const av = a[key] as number;
      const bv = b[key] as number;
      return av + (bv - av) * w;
    }
  }
  return null;
}

/** Subsolar geographic longitude for a time in ms UTC (apparent Sun, mean solar time + equation of time). */
function subsolarLongitudeDeg(nowMs: number, eotMinutes: number): number {
  const dayMs = ((nowMs % 86_400_000) + 86_400_000) % 86_400_000;
  const utHours = dayMs / 3_600_000;
  return 180 - 15 * (utHours + eotMinutes / 60);
}

/** Dipole approximation (pole 80.85° N, 72.76° W), used outside the CGM range. */
function dipoleLocalSky(
  latDeg: number,
  lonDeg: number,
  point: { x: number; y: number; z: number } | null,
  declDeg: number,
  subsolarLonDeg: number,
): { gmLat: number; mlt: number; coordSystem: "dipole" } {
  const gmPoint = geomagCoords(latDeg, lonDeg);
  const gmSun = geomagCoords(declDeg, subsolarLonDeg);
  // relLon increases with time; MLT is measured from the subsolar meridian.
  const relMlt = (((12 + (gmSun.relLon - gmPoint.relLon) / DEG / 15) % 24) + 24) % 24;
  const vectorMlt = point
    ? mltHoursAtPoint(
        point,
        GEOMAG_POLE_LAT_DEG,
        GEOMAG_POLE_LON_DEG,
        declDeg,
        subsolarLonDeg,
      )
    : null;
  return { gmLat: gmPoint.lat, mlt: vectorMlt ?? relMlt, coordSystem: "dipole" };
}

/** Geomagnetic latitude, MLT, solar altitude and oval boundaries for one location and time. */
export function computeLocalSky(
  latDeg: number,
  lonDeg: number,
  nowMs: number,
  oval: SkyOval | null,
): LocalSkyResult | null {
  if (!isValidCoordinates(latDeg, lonDeg) || !Number.isFinite(nowMs)) return null;
  const now = new Date(nowMs);
  const sun = solarPosition(latDeg, lonDeg, now);
  const declDeg = solarDeclinationRad(now) / DEG;
  const eotMinutes = equationOfTimeMinutes(nowMs);
  const subsolarLonDeg = subsolarLongitudeDeg(nowMs, eotMinutes);
  const geoc = geodeticToGeocentric(latDeg, lonDeg, CGM_ALTITUDE_KM);

  let gmLat: number | null = null;
  let mlt: number | null = null;
  let coordSystem: "cgm" | "dipole" = "dipole";
  if (latDeg >= 0 && geoc) {
    gmLat = cgmLatitudeDeg(latDeg, lonDeg);
    if (gmLat !== null && gmLat > 0) {
      mlt = mltHoursAtPoint(
        geoc.vector,
        CGM_POLE_LAT_DEG,
        CGM_POLE_LON_DEG,
        declDeg,
        subsolarLonDeg,
      );
      if (mlt !== null) coordSystem = "cgm";
    }
  }
  if (coordSystem !== "cgm" || gmLat === null || mlt === null) {
    const fallback = dipoleLocalSky(latDeg, lonDeg, geoc ? geoc.vector : null, declDeg, subsolarLonDeg);
    gmLat = fallback.gmLat;
    mlt = fallback.mlt;
    coordSystem = fallback.coordSystem;
  }

  return {
    gmLat,
    mlt,
    coordSystem,
    sunAlt: sun.alt,
    mainBoundary: oval ? boundaryAtMlt(oval.sectors, mlt, "equatorwardLat") : null,
    diffuseBoundary: oval ? boundaryAtMlt(oval.sectors, mlt, "diffuseLat") : null,
    polewardBoundary: oval ? boundaryAtMlt(oval.sectors, mlt, "polewardLat") : null,
  };
}

/** Shortest signed angle from `fromDeg` to `toDeg` in (-180, 180]. */
export function signedAngleDeg(fromDeg: number, toDeg: number): number {
  return norm180(toDeg - fromDeg);
}
