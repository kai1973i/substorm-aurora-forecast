/**
 * Coarse viewing direction and height of the auroral oval for a location.
 * Pure geometry only: clearly an approximation for photo framing, not a visibility forecast.
 */
import { geomagneticPoleBearingDeg } from "./local-sky.ts";
import { CGM_POLE_LAT_DEG, CGM_POLE_LON_DEG } from "./cgm.ts";

const DEG = Math.PI / 180;
const EARTH_RADIUS_KM = 6371;
/** Typical green aurora emission altitude used for the elevation angle. */
export const OVAL_TARGET_HEIGHT_KM = 120;

const COMPASS_16 = [
  "N",
  "NNO",
  "NO",
  "ONO",
  "O",
  "OSO",
  "SO",
  "SSO",
  "S",
  "SSW",
  "SW",
  "WSW",
  "W",
  "WNW",
  "NW",
  "NNW",
] as const;

const DIRECTIONS_8 = [
  "Norden",
  "Nordosten",
  "Osten",
  "Südosten",
  "Süden",
  "Südwesten",
  "Westen",
  "Nordwesten",
] as const;

function norm360(value: number): number {
  return ((value % 360) + 360) % 360;
}

export function compassPoint(bearingDeg: number): string {
  const idx = Math.round(norm360(bearingDeg) / 22.5) % 16;
  return COMPASS_16[idx];
}

export function directionWord(bearingDeg: number): string {
  const idx = Math.round(norm360(bearingDeg) / 45) % 8;
  return DIRECTIONS_8[idx];
}

/**
 * Elevation angle in degrees of an oval point at `deltaLatDeg` angular distance
 * (along the great circle towards the target) and `targetHeightKm` over the Earth's
 * surface. Negative values mean below the horizon.
 */
export function ovalElevationDeg(
  deltaLatDeg: number,
  targetHeightKm = OVAL_TARGET_HEIGHT_KM,
): number | null {
  if (!Number.isFinite(deltaLatDeg) || !Number.isFinite(targetHeightKm) || targetHeightKm <= 0) {
    return null;
  }
  const delta = Math.min(179, Math.abs(deltaLatDeg)) * DEG;
  const r = EARTH_RADIUS_KM;
  const top = r + targetHeightKm;
  const up = top * Math.cos(delta) - r;
  const horizontal = top * Math.sin(delta);
  return Math.atan2(up, horizontal) / DEG;
}

export type OvalRelation = "equatorward" | "inside" | "poleward" | "unavailable";

export interface OvalViewInput {
  lat: number;
  lon: number;
  gmLat: number;
  mainBoundary: number | null;
  polewardBoundary?: number | null;
}

export interface OvalViewGuide {
  relation: OvalRelation;
  /** Compass bearing to look at, degrees clockwise from true north; null if unavailable. */
  targetBearingDeg: number | null;
  compassPoint: string | null;
  directionWord: string | null;
  /** Elevation of the target in degrees; null when overhead (inside) or unavailable. */
  elevationDeg: number | null;
  /** True if the target is above the horizon; null when unknown/overhead. */
  visible: boolean | null;
  headline: string;
  detail: string;
}

function roundDeg(value: number): number {
  return Math.round(norm360(value));
}

/**
 * Coarse view guide:
 * - equatorward of the oval: look toward the geomagnetic pole (usually north) at the
 *   equatorward boundary, elevation from 120 km emission height;
 * - inside the oval: look toward the pole or overhead;
 * - poleward of the oval: look equatorward (opposite the pole direction).
 * The app only models the northern hemisphere oval; southern latitudes return unavailable.
 */
export function computeOvalView(input: OvalViewInput): OvalViewGuide {
  const { lat, lon, gmLat, mainBoundary } = input;
  const polewardBoundary =
    typeof input.polewardBoundary === "number" && Number.isFinite(input.polewardBoundary)
      ? input.polewardBoundary
      : null;

  const unavailable = (headline: string, detail: string): OvalViewGuide => ({
    relation: "unavailable",
    targetBearingDeg: null,
    compassPoint: null,
    directionWord: null,
    elevationDeg: null,
    visible: null,
    headline,
    detail,
  });

  if (![lat, lon, gmLat].every((v) => typeof v === "number" && Number.isFinite(v))) {
    return unavailable("Keine Richtungsangabe verfügbar.", "Bitte gültige Koordinaten eingeben.");
  }
  if (lat < 0) {
    return unavailable(
      "Keine Richtungsangabe für die Südhalbkugel.",
      "Die App zeigt das Oval für die Nordhalbkugel. Auf der Südhalbkugel wäre die Richtung spiegelbildlich.",
    );
  }
  if (mainBoundary === null || !Number.isFinite(mainBoundary)) {
    return unavailable(
      "Keine Richtungsangabe verfügbar.",
      "Das Oval ist derzeit nicht verfügbar; die Richtung lässt sich noch nicht ableiten.",
    );
  }

  // The oval is defined in CGM; use the CGM pole for the viewing direction.
  const poleBearing = geomagneticPoleBearingDeg(lat, lon, CGM_POLE_LAT_DEG, CGM_POLE_LON_DEG);
  if (poleBearing === null) {
    return unavailable("Keine Richtungsangabe verfügbar.", "Bitte gültige Koordinaten eingeben.");
  }

  const targetAt = (bearingDeg: number, deltaDeg: number, relation: OvalRelation): OvalViewGuide => {
    const bearing = roundDeg(bearingDeg);
    const word = directionWord(bearing);
    const point = compassPoint(bearing);
    const elev = ovalElevationDeg(deltaDeg);
    if (elev === null) {
      return unavailable("Keine Richtungsangabe verfügbar.", "Der Winkel konnte nicht berechnet werden.");
    }
    const visible = elev > 0;
    const deltaText = deltaDeg.toFixed(1).replace(".", ",");
    const baseDetail =
      `Näherung: Ziel ist die Ovalkante bei deiner magnetischen Ortszeit in ${OVAL_TARGET_HEIGHT_KM} km Höhe ` +
      `(ca. ${deltaText}° Abstand auf dem Großkreis). Bei höherer Aktivität dehnt sich das Oval zu dir aus. ` +
      "Keine Sichtvorhersage.";
    if (!visible) {
      return {
        relation,
        targetBearingDeg: bearing,
        compassPoint: point,
        directionWord: word,
        elevationDeg: +elev.toFixed(1),
        visible: false,
        headline: `Richtung ${word} (${bearing}°): Das Oval liegt bei ${OVAL_TARGET_HEIGHT_KM} km Höhe unter dem Horizont.`,
        detail:
          baseDetail +
          " Polarlichtstrahlen reichen teils höher; bei stärkerer Ausdehnung kann es knapp über dem Horizont erscheinen.",
      };
    }
    const elevText =
      elev < 1
        ? "sehr niedrig, unter 1° über dem Horizont"
        : `etwa ${Math.round(elev)}° über dem Horizont`;
    return {
      relation,
      targetBearingDeg: bearing,
      compassPoint: point,
      directionWord: word,
      elevationDeg: +elev.toFixed(1),
      visible: true,
      headline: `Blick nach ${word} (${bearing}°), ${elevText}.`,
      detail: baseDetail,
    };
  };

  if (gmLat < mainBoundary) {
    return targetAt(poleBearing, mainBoundary - gmLat, "equatorward");
  }
  if (polewardBoundary !== null && gmLat > polewardBoundary) {
    return targetAt(poleBearing + 180, gmLat - polewardBoundary, "poleward");
  }

  const bearing = roundDeg(poleBearing);
  const word = directionWord(bearing);
  const point = compassPoint(bearing);
  return {
    relation: "inside",
    targetBearingDeg: bearing,
    compassPoint: point,
    directionWord: word,
    elevationDeg: null,
    visible: true,
    headline: `Blick nach ${word} (${bearing}°) oder über den Kopf – das Oval steht hoch am Himmel bis zum Zenit.`,
    detail:
      "Näherung: Dein Ort liegt im Bereich des Ovals. Schau nach Norden und über den Kopf; bei Aktivität sind auch andere Himmelsrichtungen möglich. Keine Sichtvorhersage.",
  };
}
