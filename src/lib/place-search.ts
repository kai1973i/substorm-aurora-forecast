/**
 * Local place search over the bundled GeoNames extract (public/data/places.json).
 * Pure helpers: fold names, validate the compact JSON rows, rank matches.
 * No network access in this module; the component loads the static JSON once.
 */
import { isValidCoordinates } from "./local-sky.ts";

export const MIN_PLACE_QUERY_LENGTH = 2;
export const PLACE_SEARCH_LIMIT = 8;

export interface PlaceDatasetMeta {
  source: string;
  url: string;
  license: string;
  licenseUrl: string;
  snapshot: string;
  count: number;
}

export interface PlaceEntry {
  name: string;
  lat: number;
  lon: number;
  country: string;
  admin1: string;
  population: number;
  /** Folded main name for prefix/word matching. */
  normName: string;
  /** Folded alternate names (other languages, German exonyms, ASCII forms). */
  aliases: readonly string[];
}

export interface PlaceIndex {
  meta: PlaceDatasetMeta;
  admin1: Readonly<Record<string, string>>;
  places: readonly PlaceEntry[];
}

export interface PlaceResult {
  name: string;
  lat: number;
  lon: number;
  country: string;
  admin1Code: string;
  admin1Name: string;
  population: number;
}

const FOLD_REPLACEMENTS: Readonly<Record<string, string>> = {
  ß: "ss",
  ø: "o",
  æ: "ae",
  œ: "oe",
  ł: "l",
  đ: "d",
  ð: "d",
  þ: "th",
  ı: "i",
  ħ: "h",
  ŧ: "t",
  ŋ: "n",
};

/**
 * Lowercases, removes diacritics and folds special letters (ø→o, ß→ss, æ→ae …),
 * so "Tromso" matches "Tromsø", "München" matches "Muenchen"/"Munchen" and
 * "Reykjavik" matches "Reykjavík". Must match scripts/build-places.mjs.
 */
export function foldPlaceText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[ßøæœłđðþıħŧŋ]/g, (ch) => FOLD_REPLACEMENTS[ch] ?? ch)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function readString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

/**
 * Parses the compact JSON from public/data/places.json. Invalid rows are dropped;
 * a missing or unusable payload throws, so callers can show a load error.
 */
export function buildPlaceIndex(raw: unknown): PlaceIndex {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Ortsliste hat ein ungültiges Format.");
  }
  const record = raw as Record<string, unknown>;
  if (!Array.isArray(record.places)) {
    throw new Error("Ortsliste enthält keine Ortsdaten.");
  }
  const metaRaw =
    record.meta && typeof record.meta === "object"
      ? (record.meta as Record<string, unknown>)
      : {};
  const meta: PlaceDatasetMeta = {
    source: readString(metaRaw.source, "GeoNames"),
    url: readString(metaRaw.url, "https://www.geonames.org/"),
    license: readString(metaRaw.license, "CC BY 4.0"),
    licenseUrl: readString(metaRaw.licenseUrl, "https://creativecommons.org/licenses/by/4.0/"),
    snapshot: readString(metaRaw.snapshot, ""),
    count: typeof metaRaw.count === "number" && Number.isFinite(metaRaw.count) ? metaRaw.count : 0,
  };

  const admin1: Record<string, string> = {};
  if (record.admin1 && typeof record.admin1 === "object" && !Array.isArray(record.admin1)) {
    for (const [code, name] of Object.entries(record.admin1 as Record<string, unknown>)) {
      if (typeof name === "string" && name.trim()) admin1[code] = name.trim();
    }
  }

  const places: PlaceEntry[] = [];
  for (const row of record.places) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const name = typeof row[0] === "string" ? row[0].trim() : "";
    const lat = row[1];
    const lon = row[2];
    if (!name) continue;
    if (typeof lat !== "number" || typeof lon !== "number") continue;
    if (!isValidCoordinates(lat, lon)) continue;
    const normName = foldPlaceText(name);
    if (!normName) continue;
    const country = typeof row[3] === "string" ? row[3].trim().toUpperCase() : "";
    const adminCode = typeof row[4] === "string" ? row[4].trim() : "";
    const population =
      typeof row[5] === "number" && Number.isFinite(row[5]) && row[5] > 0 ? row[5] : 0;

    const aliases: string[] = [];
    const seen = new Set<string>([normName]);
    if (typeof row[6] === "string" && row[6].length > 0) {
      for (const part of row[6].split("|")) {
        const normalized = foldPlaceText(part);
        if (!normalized || seen.has(normalized)) continue;
        seen.add(normalized);
        aliases.push(normalized);
      }
    }
    places.push({
      name,
      lat,
      lon,
      country,
      admin1: adminCode,
      population,
      normName,
      aliases,
    });
  }

  if (places.length === 0) {
    throw new Error("Ortsliste enthält keine gültigen Orte.");
  }
  return { meta, admin1, places };
}

function scoreName(text: string, query: string): number {
  if (!text) return 0;
  if (text === query) return 100;
  if (text.startsWith(query)) return 85;
  if (query.length >= 2 && text.includes(" ")) {
    for (const word of text.split(" ")) {
      if (word.startsWith(query)) return 70;
    }
  }
  if (query.length >= 3 && text.includes(query)) return 50;
  return 0;
}

/**
 * Ranks places for a query: exact name, prefix, word start, substring. Aliases
 * (German exonyms, English names, local names) count like the main name, so
 * "Vienna" finds Wien; ties are ordered by population, then by name.
 */
export function searchPlaces(
  index: PlaceIndex,
  query: string,
  limit: number = PLACE_SEARCH_LIMIT,
): PlaceResult[] {
  const q = foldPlaceText(query);
  if (q.length < MIN_PLACE_QUERY_LENGTH) return [];
  const max = Math.max(1, Math.min(20, Math.trunc(limit) || PLACE_SEARCH_LIMIT));
  const scored: { entry: PlaceEntry; score: number }[] = [];
  for (const entry of index.places) {
    let score = scoreName(entry.normName, q);
    for (const alias of entry.aliases) {
      const aliasScore = scoreName(alias, q);
      if (aliasScore > score) score = aliasScore;
    }
    if (score > 0) scored.push({ entry, score });
  }
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      b.entry.population - a.entry.population ||
      a.entry.name.localeCompare(b.entry.name, "de"),
  );
  return scored.slice(0, max).map(({ entry }) => {
    const code = entry.country && entry.admin1 ? `${entry.country}.${entry.admin1}` : "";
    return {
      name: entry.name,
      lat: entry.lat,
      lon: entry.lon,
      country: entry.country,
      admin1Code: entry.admin1,
      admin1Name: code ? (index.admin1[code] ?? "") : "",
      population: entry.population,
    };
  });
}
