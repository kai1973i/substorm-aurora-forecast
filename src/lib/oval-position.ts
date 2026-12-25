/**
 * Plain-language position of the selected location relative to the northern
 * auroral oval (equatorward main edge, poleward main edge, diffuse edge).
 * Pure text/geometry classification; no new forecast.
 */
export type OvalPositionZone = "main" | "poleward" | "diffuse" | "outside" | "unavailable";

export interface OvalPosition {
  zone: OvalPositionZone;
  /** Distance to the boundary named in the headline in degrees, or null. */
  distanceDeg: number | null;
  headline: string;
  detail: string;
}

export interface OvalPositionInput {
  lat: number;
  gmLat: number;
  mainBoundary: number | null;
  polewardBoundary?: number | null;
  diffuseBoundary: number | null;
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function distanceText(value: number): string {
  const rounded = Math.round(Math.max(0, value) * 10) / 10;
  if (rounded < 0.05) return "weniger als 0,1";
  return rounded.toLocaleString("de-DE", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

/**
 * Classify a location relative to the northern oval. Distances are in degrees
 * of geomagnetic latitude; the caller supplies latitudes in the same system
 * (CGM for the CGM oval).
 */
export function classifyOvalPosition(input: OvalPositionInput): OvalPosition {
  const { lat, gmLat, mainBoundary, diffuseBoundary } = input;
  const polewardBoundary = finite(input.polewardBoundary) ? input.polewardBoundary : null;

  if (!finite(lat) || !finite(gmLat)) {
    return {
      zone: "unavailable",
      distanceDeg: null,
      headline: "Keine Oval-Lage verfügbar",
      detail: "Standort oder geomagnetische Breite fehlen gerade.",
    };
  }
  if (lat < 0 || gmLat < 0) {
    return {
      zone: "unavailable",
      distanceDeg: null,
      headline: "Keine Oval-Lage für die Südhalbkugel",
      detail: "Die App zeigt das Oval für die Nordhalbkugel; für den Süden gibt es keine Aussage.",
    };
  }
  if (!finite(mainBoundary) || !finite(diffuseBoundary)) {
    return {
      zone: "unavailable",
      distanceDeg: null,
      headline: "Keine Oval-Lage verfügbar",
      detail: "Die Ovalgrenzen sind derzeit nicht verfügbar.",
    };
  }

  if (gmLat >= mainBoundary) {
    if (polewardBoundary !== null && gmLat > polewardBoundary) {
      const distance = gmLat - polewardBoundary;
      return {
        zone: "poleward",
        distanceDeg: distance,
        headline: `${distanceText(distance)}° polwärts der polwärtigen Grenze`,
        detail:
          "Ihr Ort liegt polwärts des Hauptovals. Bei ruhiger Lage liegt das Oval weiter äquatorwärts; bei Ausdehnung kann Polarlicht bis über den Kopf reichen.",
      };
    }
    return {
      zone: "main",
      distanceDeg: null,
      headline: "Im Hauptoval",
      detail:
        polewardBoundary !== null
          ? "Ihr Ort liegt zwischen der äquatorwärtigen und der polwärtigen Grenze. Bei klarem Himmel sind Polarlichtbögen möglich."
          : "Ihr Ort liegt im Bereich des Hauptovals. Bei klarem Himmel sind Polarlichtbögen möglich.",
    };
  }

  if (gmLat >= diffuseBoundary) {
    const distance = mainBoundary - gmLat;
    return {
      zone: "diffuse",
      distanceDeg: distance,
      headline: "Im diffusen Bereich",
      detail: `${distanceText(distance)}° äquatorwärts der Hauptgrenze. Diffuses Polarlicht ist möglich; das helle Hauptoval liegt weiter polwärts.`,
    };
  }

  const distance = diffuseBoundary - gmLat;
  return {
    zone: "outside",
    distanceDeg: distance,
    headline: `${distanceText(distance)}° äquatorwärts der diffusen Grenze`,
    detail:
      "Ihr Ort liegt außerhalb des Polarlicht-Ovals. Erst bei deutlich höherer Aktivität kann Polarlicht bis dorthin reichen.",
  };
}
