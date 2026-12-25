/**
 * Local sky geometry for the "Lokale Sichtbarkeit" card and the outdoor quick status.
 * Pure functions only: no React, no fetch. Geomagnetic latitude uses the same dipole
 * approximation as the OVATION comparison (pole 80.85° N, 72.76° W).
 */

const DEG = Math.PI / 180;
const POLE_LAT = 80.85 * DEG;
const POLE_LON = -72.76 * DEG;

/** Sun altitude below this value (degrees) counts as dark enough to see aurora. */
export const DARK_SUN_ALT_DEG = -6;

export interface SkyOvalSector {
  mlt: number;
  equatorwardLat: number;
  diffuseLat: number;
}

export interface SkyOval {
  sectors: SkyOvalSector[];
}

export interface LocalSkyResult {
  gmLat: number;
  mlt: number;
  sunAlt: number;
  mainBoundary: number | null;
  diffuseBoundary: number | null;
}

export function isValidCoordinates(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180
  );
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

function solarPosition(latDeg: number, lonDeg: number, date: Date): { alt: number; decl: number } {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const dayOfYear = (date.getTime() - start) / 86_400_000;
  const decl = -23.44 * DEG * Math.cos((2 * Math.PI * (dayOfYear + 10)) / 365.25);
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

function boundaryAtMlt(
  sectors: SkyOvalSector[],
  mlt: number,
  key: "equatorwardLat" | "diffuseLat",
): number | null {
  if (sectors.length === 0) return null;
  const pts = [...sectors].sort((a, b) => a.mlt - b.mlt);
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const span = ((b.mlt - a.mlt + 24) % 24) || 24;
    const d = (mlt - a.mlt + 24) % 24;
    if (d <= span + 1e-9) {
      const w = span > 0 ? d / span : 0;
      return a[key] + (b[key] - a[key]) * w;
    }
  }
  return null;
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
  const gmPoint = geomagCoords(latDeg, lonDeg);
  const sun = solarPosition(latDeg, lonDeg, now);
  const gmSun = geomagCoords(
    sun.decl / DEG,
    -15 * (now.getUTCHours() + now.getUTCMinutes() / 60 - 12),
  );
  const mlt = (((12 + (gmPoint.relLon - gmSun.relLon) / DEG / 15) % 24) + 24) % 24;
  return {
    gmLat: gmPoint.lat,
    mlt,
    sunAlt: sun.alt,
    mainBoundary: oval ? boundaryAtMlt(oval.sectors, mlt, "equatorwardLat") : null,
    diffuseBoundary: oval ? boundaryAtMlt(oval.sectors, mlt, "diffuseLat") : null,
  };
}
