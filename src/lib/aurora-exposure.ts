/**
 * Starting points for aurora photography. Pure arithmetic approximations based
 * on focal length, sensor size/resolution and aperture (NPF rule and 500 rule),
 * plus a plain-language classification of twilight and moonlight for ISO
 * starting values. No camera control, no new data source and no guarantee of a
 * well-exposed image.
 */

export type SensorFormatId = "full-frame" | "aps-c" | "mft" | "one-inch" | "smartphone";

export interface SensorFormat {
  id: SensorFormatId;
  label: string;
  /** Approximate crop factor relative to full frame. */
  crop: number;
  widthMm: number;
  heightMm: number;
  defaultMegapixels: number;
}

export const SENSOR_FORMATS: readonly SensorFormat[] = [
  {
    id: "full-frame",
    label: "Vollformat",
    crop: 1,
    widthMm: 36,
    heightMm: 24,
    defaultMegapixels: 24,
  },
  {
    id: "aps-c",
    label: "APS-C",
    crop: 1.5,
    widthMm: 23.5,
    heightMm: 15.6,
    defaultMegapixels: 24,
  },
  {
    id: "mft",
    label: "Micro Four Thirds",
    crop: 2,
    widthMm: 17.3,
    heightMm: 13,
    defaultMegapixels: 20,
  },
  {
    id: "one-inch",
    label: "1 Zoll",
    crop: 2.7,
    widthMm: 13.2,
    heightMm: 8.8,
    defaultMegapixels: 20,
  },
  {
    id: "smartphone",
    label: "Smartphone (Hauptkamera)",
    crop: 3.5,
    widthMm: 9.8,
    heightMm: 7.3,
    defaultMegapixels: 12,
  },
];

export function getSensorFormat(id: string): SensorFormat | null {
  return SENSOR_FORMATS.find((sensor) => sensor.id === id) ?? null;
}

export type ExposureLightKind = "too_bright" | "twilight" | "dark" | "unknown";

export interface ExposureMoon {
  altitudeDeg: number;
  /** Illuminated fraction 0..1. */
  illumination: number;
}

export interface AuroraExposureInput {
  /** Actual lens focal length in mm (not full-frame equivalent). */
  focalLengthMm: number;
  sensorId: SensorFormatId;
  megapixels: number;
  /** Aperture as f-number, e.g. 2.8. */
  aperture: number;
  /** Solar altitude in degrees, or null if the location is unknown. */
  sunAltDeg: number | null;
  /** Moon altitude and illumination, or null if unknown. */
  moon: ExposureMoon | null;
}

export type ExposureGuideRule = "npf" | "rule500";

export interface AuroraExposureResult {
  sensorId: SensorFormatId;
  sensorLabel: string;
  crop: number;
  focalLengthMm: number;
  equivalentFocalMm: number;
  megapixels: number;
  aperture: number;
  pixelPitchUm: number;
  /** NPF rule: (35 * aperture + 30 * pixel pitch in µm) / focal length in mm. */
  npfSeconds: number;
  /** 500 rule: 500 / (focal length * crop factor). */
  rule500Seconds: number;
  /** Smaller of NPF and 500 rule: the more cautious start value. */
  guideSeconds: number;
  guideRule: ExposureGuideRule;
  lightKind: ExposureLightKind;
  lightTitle: string;
  lightDetail: string;
  /** Starting ISO range at open aperture, or null when it is too bright. */
  isoLow: number | null;
  isoHigh: number | null;
  apertureText: string;
}

/** Moon above the horizon with at least this illuminated fraction counts as bright. */
export const EXPOSURE_BRIGHT_MOON_ILLUMINATION = 0.4;

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function formatShutterSeconds(seconds: number): string {
  if (!finite(seconds) || seconds <= 0) return "–";
  if (seconds >= 100) return `${Math.round(seconds).toLocaleString("de-DE")} s`;
  if (seconds >= 10) return `${Math.round(seconds)} s`;
  if (seconds >= 1) return `${seconds.toFixed(1).replace(".", ",")} s`;
  return `${seconds.toFixed(2).replace(".", ",")} s`;
}

export function formatIsoStart(low: number | null, high: number | null): string {
  if (low === null || high === null || !finite(low) || !finite(high)) return "–";
  const fmt = (value: number) => String(Math.round(value));
  return low === high ? `ISO ${fmt(low)}` : `ISO ${fmt(low)}–${fmt(high)}`;
}

function apertureText(aperture: number): string {
  const n = aperture.toLocaleString("de-DE", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  if (aperture <= 2) return `Blende f/${n}: sehr lichtstark; offen lassen.`;
  if (aperture <= 3.2) {
    return `Blende f/${n}: typischer Startwert; für maximale Lichtmenge offen lassen.`;
  }
  if (aperture <= 5.6) {
    return `Blende f/${n}: schon abgeblendet; möglichst weiter öffnen, sonst höhere ISO nötig.`;
  }
  return `Blende f/${n}: stark abgeblendet; für Polarlicht möglichst offen arbeiten.`;
}

export function computeAuroraExposure(input: AuroraExposureInput): AuroraExposureResult | null {
  const sensor = getSensorFormat(input.sensorId);
  if (!sensor) return null;
  const focal = input.focalLengthMm;
  const megapixels = input.megapixels;
  const aperture = input.aperture;
  if (!finite(focal) || focal < 1 || focal > 2000) return null;
  if (!finite(megapixels) || megapixels < 1 || megapixels > 200) return null;
  if (!finite(aperture) || aperture < 0.7 || aperture > 32) return null;
  if (input.sunAltDeg !== null && !finite(input.sunAltDeg)) return null;
  if (input.moon !== null) {
    if (
      !finite(input.moon.altitudeDeg) ||
      input.moon.altitudeDeg < -90 ||
      input.moon.altitudeDeg > 90 ||
      !finite(input.moon.illumination) ||
      input.moon.illumination < 0 ||
      input.moon.illumination > 1
    ) {
      return null;
    }
  }

  const sensorAreaMm2 = sensor.widthMm * sensor.heightMm;
  const pixelPitchUm = Math.sqrt(sensorAreaMm2 / (megapixels * 1_000_000)) * 1000;
  const npfRaw = (35 * aperture + 30 * pixelPitchUm) / focal;
  const rule500Raw = 500 / (focal * sensor.crop);
  const guideRule: ExposureGuideRule = npfRaw <= rule500Raw ? "npf" : "rule500";
  const guideSeconds = round1(Math.min(npfRaw, rule500Raw));

  const moon = input.moon;
  const sun = input.sunAltDeg;
  const moonAltitude = moon ? Math.round(moon.altitudeDeg) : null;
  const moonPercent = moon ? Math.round(moon.illumination * 100) : null;
  const brightMoon =
    moon !== null &&
    moon.altitudeDeg > 0 &&
    moon.illumination >= EXPOSURE_BRIGHT_MOON_ILLUMINATION;

  let lightKind: ExposureLightKind;
  let lightTitle: string;
  let lightDetail: string;
  let isoLow: number | null;
  let isoHigh: number | null;

  if (sun === null) {
    lightKind = "unknown";
    lightTitle = "Lichtlage unbekannt";
    lightDetail =
      "Ohne gültigen Standort fehlen Sonnenhöhe und Mond. Startwert ISO 1600–3200 bei offener Blende für dunklen Himmel; an Mond und Dämmerung anpassen.";
    isoLow = 1600;
    isoHigh = 3200;
  } else if (sun >= -6) {
    lightKind = "too_bright";
    lightTitle = "Zu hell";
    lightDetail =
      "Die Sonne steht über −6°. Bei Tageslicht oder heller Dämmerung ist Polarlicht nicht fotografisch sichtbar; warte auf Dunkelheit.";
    isoLow = null;
    isoHigh = null;
  } else if (sun >= -18) {
    lightKind = "twilight";
    lightTitle = "Dämmerung";
    lightDetail =
      "Die Sonne steht zwischen −6° und −18°: Der Himmel ist noch aufgehellt. Nur kräftiges Polarlicht ist fotografisch sichtbar; Startwert ISO 800–1600 bei offener Blende." +
      (brightMoon
        ? ` Der Mond steht zusätzlich hell über dem Horizont (${moonPercent} %, ${moonAltitude}° hoch).`
        : "");
    isoLow = 800;
    isoHigh = 1600;
  } else {
    lightKind = "dark";
    lightTitle = "Astronomisch dunkel";
    if (moon === null) {
      lightDetail =
        "Startwert ISO 1600–3200 bei offener Blende; bei hellem Polarlicht ISO senken oder kürzer belichten.";
      isoLow = 1600;
      isoHigh = 3200;
    } else if (moon.altitudeDeg <= 0) {
      lightDetail =
        "Der Mond steht unter dem Horizont. Startwert ISO 1600–3200 bei offener Blende; bei hellem Polarlicht ISO senken oder kürzer belichten.";
      isoLow = 1600;
      isoHigh = 3200;
    } else if (brightMoon) {
      lightDetail =
        `Der Mond steht hell über dem Horizont (${moonPercent} %, ${moonAltitude}° hoch) und hellt den Himmel auf. Startwert ISO 400–800 bei offener Blende; kürzer belichten, wenn das Bild zu hell wird.`;
      isoLow = 400;
      isoHigh = 800;
    } else {
      lightDetail =
        `Der Mond steht nur schwach am Himmel (${moonPercent} %, ${moonAltitude}° hoch). Startwert ISO 1600–3200 bei offener Blende; bei hellem Polarlicht ISO senken oder kürzer belichten.`;
      isoLow = 1600;
      isoHigh = 3200;
    }
  }

  return {
    sensorId: sensor.id,
    sensorLabel: sensor.label,
    crop: sensor.crop,
    focalLengthMm: focal,
    equivalentFocalMm: round1(focal * sensor.crop),
    megapixels,
    aperture,
    pixelPitchUm: round1(pixelPitchUm),
    npfSeconds: round1(npfRaw),
    rule500Seconds: round1(rule500Raw),
    guideSeconds,
    guideRule,
    lightKind,
    lightTitle,
    lightDetail,
    isoLow,
    isoHigh,
    apertureText: apertureText(aperture),
  };
}
