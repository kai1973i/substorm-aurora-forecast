/**
 * Saved observation places, stored only in the browser (localStorage).
 * Pure state helpers: two to five places can be saved, selected and removed.
 */
import { isValidCoordinates } from "./local-sky.ts";

export const PLACES_STORAGE_KEY = "substorm-places-v1";
export const PLACES_MAX = 5;
export const PLACE_NAME_MAX_LENGTH = 40;
export const DEFAULT_PLACE_COORDS: Readonly<{ lat: number; lon: number }> = Object.freeze({
  lat: 60.17,
  lon: 24.94,
});

export interface SavedPlace {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

export interface PlacesState {
  places: SavedPlace[];
  activeId: string | null;
  lat: number;
  lon: number;
}

export interface AddPlaceResult {
  state: PlacesState;
  error: string | null;
}

export function createPlacesState(): PlacesState {
  return {
    places: [],
    activeId: null,
    lat: DEFAULT_PLACE_COORDS.lat,
    lon: DEFAULT_PLACE_COORDS.lon,
  };
}

function roundCoord(value: number): number {
  return +value.toFixed(4);
}

function normalizeName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/\s+/g, " ").slice(0, PLACE_NAME_MAX_LENGTH);
}

function sanitizePlaces(raw: unknown): SavedPlace[] {
  if (!Array.isArray(raw)) return [];
  const out: SavedPlace[] = [];
  const ids = new Set<string>();
  for (const item of raw) {
    if (out.length >= PLACES_MAX) break;
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    const id = typeof record.id === "string" ? record.id.trim().slice(0, 80) : "";
    const name = normalizeName(record.name);
    const lat = record.lat;
    const lon = record.lon;
    if (!id || ids.has(id) || !name) continue;
    if (typeof lat !== "number" || typeof lon !== "number" || !isValidCoordinates(lat, lon)) continue;
    ids.add(id);
    out.push({ id, name, lat: roundCoord(lat), lon: roundCoord(lon) });
  }
  return out;
}

/** Parse stored JSON; invalid entries are dropped and coordinates fall back safely. */
export function parsePlacesState(raw: string | null): PlacesState {
  const fallback = createPlacesState();
  if (typeof raw !== "string" || raw.length === 0) return fallback;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return fallback;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return fallback;
  const record = parsed as Record<string, unknown>;
  const places = sanitizePlaces(record.places);
  const activeId =
    typeof record.activeId === "string" && places.some((p) => p.id === record.activeId)
      ? record.activeId
      : null;
  if (activeId !== null) {
    const place = places.find((p) => p.id === activeId)!;
    return { places, activeId, lat: place.lat, lon: place.lon };
  }
  const lat = record.lat;
  const lon = record.lon;
  if (typeof lat === "number" && typeof lon === "number" && isValidCoordinates(lat, lon)) {
    return { places, activeId: null, lat: roundCoord(lat), lon: roundCoord(lon) };
  }
  return {
    places,
    activeId: null,
    lat: DEFAULT_PLACE_COORDS.lat,
    lon: DEFAULT_PLACE_COORDS.lon,
  };
}

/** Stable JSON with normalized values. */
export function serializePlacesState(state: PlacesState): string {
  const places = sanitizePlaces(state.places);
  const activeId =
    typeof state.activeId === "string" && places.some((p) => p.id === state.activeId)
      ? state.activeId
      : null;
  let lat = DEFAULT_PLACE_COORDS.lat;
  let lon = DEFAULT_PLACE_COORDS.lon;
  if (activeId !== null) {
    const place = places.find((p) => p.id === activeId)!;
    lat = place.lat;
    lon = place.lon;
  } else if (
    typeof state.lat === "number" &&
    typeof state.lon === "number" &&
    Number.isFinite(state.lat) &&
    Number.isFinite(state.lon) &&
    isValidCoordinates(state.lat, state.lon)
  ) {
    lat = roundCoord(state.lat);
    lon = roundCoord(state.lon);
  }
  return JSON.stringify({ places, activeId, lat, lon });
}

/** Save a new named place and make it the active location. */
export function addPlace(state: PlacesState, place: SavedPlace): AddPlaceResult {
  const name = normalizeName(place.name);
  if (!name) return { state, error: "Bitte einen Namen für den Ort eingeben." };
  if (
    typeof place.lat !== "number" ||
    typeof place.lon !== "number" ||
    !isValidCoordinates(place.lat, place.lon)
  ) {
    return { state, error: "Bitte gültige Koordinaten eingeben." };
  }
  if (state.places.length >= PLACES_MAX) {
    return { state, error: `Höchstens ${PLACES_MAX} Orte können gespeichert werden.` };
  }
  const id = typeof place.id === "string" ? place.id.trim() : "";
  if (!id || state.places.some((p) => p.id === id)) {
    return { state, error: "Ort konnte nicht gespeichert werden." };
  }
  if (state.places.some((p) => p.name.toLocaleLowerCase("de-DE") === name.toLocaleLowerCase("de-DE"))) {
    return { state, error: "Dieser Name ist schon vergeben." };
  }
  const lat = roundCoord(place.lat);
  const lon = roundCoord(place.lon);
  if (state.places.some((p) => Math.abs(p.lat - lat) < 1e-4 && Math.abs(p.lon - lon) < 1e-4)) {
    return { state, error: "Dieser Ort ist schon gespeichert." };
  }
  const saved: SavedPlace = { id, name, lat, lon };
  return {
    state: { places: [...state.places, saved], activeId: id, lat, lon },
    error: null,
  };
}

/** Remove a saved place. The current coordinates stay if the active place is removed. */
export function removePlace(state: PlacesState, id: string): PlacesState {
  const places = state.places.filter((p) => p.id !== id);
  if (places.length === state.places.length) return state;
  return {
    places,
    activeId: state.activeId === id ? null : state.activeId,
    lat: state.lat,
    lon: state.lon,
  };
}

/** Switch to a saved place by id. Unknown ids leave the state unchanged. */
export function selectPlace(state: PlacesState, id: string): PlacesState {
  const place = state.places.find((p) => p.id === id);
  if (!place) return state;
  return { ...state, activeId: id, lat: place.lat, lon: place.lon };
}

/** Keep the saved list but mark the current coordinates as a custom (unsaved) location. */
export function markCustomLocation(state: PlacesState, lat: number, lon: number): PlacesState {
  if (typeof lat !== "number" || typeof lon !== "number" || !isValidCoordinates(lat, lon)) {
    return state.activeId === null ? state : { ...state, activeId: null };
  }
  return { ...state, activeId: null, lat: roundCoord(lat), lon: roundCoord(lon) };
}
