export interface GeographicLocation {
  latitude: number;
  longitude: number;
}

export interface OvationCell {
  longitude: number;
  latitude: number;
  probability: number;
}

export interface OvationForecast {
  forecastTime: string;
  observationTime: string;
  cells: OvationCell[];
}

export interface NearbyOvationProbability {
  probability: number;
  distanceDegrees: number;
}

export interface OvationNeighborhoodCell extends NearbyOvationProbability {
  longitudeOffset: number;
  latitudeOffset: number;
}

export const OVATION_URL =
  "https://services.swpc.noaa.gov/json/ovation_aurora_latest.json";
export const MAX_OVATION_CELL_DISTANCE_DEGREES = 1.5;
export const LOCATION_STORAGE_KEY = "substorm-local-location-v1";

export function isValidLocation(location: GeographicLocation): boolean {
  return (
    Number.isFinite(location.latitude) &&
    location.latitude >= -90 &&
    location.latitude <= 90 &&
    Number.isFinite(location.longitude) &&
    location.longitude >= -180 &&
    location.longitude <= 180
  );
}

export function parseOvationForecast(payload: unknown): OvationForecast {
  if (!payload || typeof payload !== "object") {
    throw new Error("Die NOAA-OVATION-Antwort ist kein gültiges Objekt.");
  }
  const data = payload as Record<string, unknown>;
  const forecastTime = data["Forecast Time"];
  const observationTime = data["Observation Time"];
  const coordinates = data.coordinates;
  if (
    typeof forecastTime !== "string" ||
    !Number.isFinite(Date.parse(forecastTime)) ||
    typeof observationTime !== "string" ||
    !Number.isFinite(Date.parse(observationTime)) ||
    !Array.isArray(coordinates)
  ) {
    throw new Error("Die NOAA-OVATION-Antwort enthält keine gültigen Zeitangaben oder Rasterdaten.");
  }
  const cells: OvationCell[] = [];
  for (const row of coordinates) {
    if (
      Array.isArray(row) &&
      row.length >= 3 &&
      typeof row[0] === "number" &&
      Number.isFinite(row[0]) &&
      typeof row[1] === "number" &&
      Number.isFinite(row[1]) &&
      typeof row[2] === "number" &&
      Number.isFinite(row[2]) &&
      row[1] >= -90 &&
      row[1] <= 90 &&
      row[2] >= 0 &&
      row[2] <= 100
    ) {
      cells.push({
        longitude: row[0],
        latitude: row[1],
        probability: row[2],
      });
    }
  }
  if (cells.length === 0) {
    throw new Error("Das NOAA-OVATION-Raster enthält keine gültigen Wahrscheinlichkeiten.");
  }
  return { forecastTime, observationTime, cells };
}

function normalizeLongitude(longitude: number): number {
  return ((longitude % 360) + 360) % 360;
}

function angularDistanceDegrees(
  a: GeographicLocation,
  b: GeographicLocation,
): number {
  const rad = Math.PI / 180;
  const lat1 = a.latitude * rad;
  const lat2 = b.latitude * rad;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLon =
    (normalizeLongitude(b.longitude) - normalizeLongitude(a.longitude)) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return (2 * Math.asin(Math.sqrt(Math.min(1, h)))) / rad;
}

export function findNearbyOvationProbability(
  forecast: OvationForecast,
  location: GeographicLocation,
): NearbyOvationProbability | null {
  if (!isValidLocation(location)) {
    throw new Error("Breiten- oder Längengrad liegt außerhalb des gültigen Bereichs.");
  }
  let nearest: NearbyOvationProbability | null = null;
  for (const cell of forecast.cells) {
    const distanceDegrees = angularDistanceDegrees(location, {
      latitude: cell.latitude,
      longitude: cell.longitude,
    });
    if (!nearest || distanceDegrees < nearest.distanceDegrees) {
      nearest = { probability: cell.probability, distanceDegrees };
    }
  }
  return nearest && nearest.distanceDegrees <= MAX_OVATION_CELL_DISTANCE_DEGREES
    ? nearest
    : null;
}

export function getOvationNeighborhood(
  forecast: OvationForecast,
  location: GeographicLocation,
  radiusDegrees = 5,
): OvationNeighborhoodCell[] {
  if (!isValidLocation(location) || !Number.isFinite(radiusDegrees) || radiusDegrees <= 0) {
    throw new Error("Ungültiger Standort oder Kartenradius.");
  }
  const longitude = normalizeLongitude(location.longitude);
  return forecast.cells.flatMap((cell) => {
    const distanceDegrees = angularDistanceDegrees(location, {
      latitude: cell.latitude,
      longitude: cell.longitude,
    });
    if (distanceDegrees > radiusDegrees) return [];
    const longitudeOffset =
      (((normalizeLongitude(cell.longitude) - longitude + 540) % 360) - 180);
    return [
      {
        longitudeOffset,
        latitudeOffset: cell.latitude - location.latitude,
        probability: cell.probability,
        distanceDegrees,
      },
    ];
  });
}

export function solarElevationDegrees(
  location: GeographicLocation,
  timeMs: number,
): number {
  if (!isValidLocation(location) || !Number.isFinite(timeMs)) {
    throw new Error("Ungültiger Standort oder Zeitpunkt für die Sonnenhöhe.");
  }
  const date = new Date(timeMs);
  const yearStart = Date.UTC(date.getUTCFullYear(), 0, 0);
  const dayOfYear = Math.floor((timeMs - yearStart) / 86_400_000);
  const hour =
    date.getUTCHours() +
    date.getUTCMinutes() / 60 +
    date.getUTCSeconds() / 3600;
  const gamma =
    (2 * Math.PI * (dayOfYear - 1 + (hour - 12) / 24)) /
    (date.getUTCFullYear() % 4 === 0 ? 366 : 365);
  const declination =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);
  const equationOfTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));
  const trueSolarMinutes =
    ((hour * 60 + equationOfTime + 4 * location.longitude) % 1440 + 1440) %
    1440;
  const hourAngle = ((trueSolarMinutes / 4 - 180) * Math.PI) / 180;
  const latitude = (location.latitude * Math.PI) / 180;
  const sinElevation =
    Math.sin(latitude) * Math.sin(declination) +
    Math.cos(latitude) * Math.cos(declination) * Math.cos(hourAngle);
  return (Math.asin(Math.max(-1, Math.min(1, sinElevation))) * 180) / Math.PI;
}

export function solarLightCondition(elevationDegrees: number): string {
  if (!Number.isFinite(elevationDegrees)) {
    throw new Error("Ungültige Sonnenhöhe.");
  }
  if (elevationDegrees > -0.833) return "Tag";
  if (elevationDegrees > -6) return "bürgerliche Dämmerung";
  if (elevationDegrees > -12) return "nautische Dämmerung";
  return "dunkel (Sonne unter −12°)";
}

export function loadSavedLocation(storage: Storage): GeographicLocation | null {
  const serialized = storage.getItem(LOCATION_STORAGE_KEY);
  if (serialized === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(serialized);
  } catch {
    throw new Error("Der gespeicherte Standort ist beschädigt und konnte nicht gelesen werden.");
  }
  const saved = payloadRecord(parsed);
  const latitude = saved?.latitude;
  const longitude = saved?.longitude;
  if (
    typeof latitude !== "number" ||
    typeof longitude !== "number"
  ) {
    throw new Error("Der gespeicherte Standort hat ungültige Koordinaten.");
  }
  const location = { latitude, longitude };
  if (!isValidLocation(location)) {
    throw new Error("Der gespeicherte Standort hat ungültige Koordinaten.");
  }
  return location;
}

function payloadRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object"
    ? (value as Record<string, unknown>)
    : null;
}

export function saveLocation(
  storage: Storage,
  location: GeographicLocation,
): void {
  if (!isValidLocation(location)) {
    throw new Error("Breiten- oder Längengrad liegt außerhalb des gültigen Bereichs.");
  }
  storage.setItem(LOCATION_STORAGE_KEY, JSON.stringify(location));
}
