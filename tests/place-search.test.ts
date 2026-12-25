import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  MIN_PLACE_QUERY_LENGTH,
  PLACE_SEARCH_LIMIT,
  buildPlaceIndex,
  foldPlaceText,
  searchPlaces,
  type PlaceIndex,
} from "../src/lib/place-search.ts";

const raw = {
  meta: {
    source: "GeoNames",
    url: "https://www.geonames.org/",
    license: "CC BY 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
    snapshot: "2026-12-25",
    count: 9,
  },
  admin1: {
    "AT.09": "Bundesland Wien",
    "AT.03": "Niederösterreich",
    "DE.02": "Bayern",
    "NO.54": "Troms",
    "US.PA": "Pennsylvania",
    "US.MO": "Missouri",
  },
  places: [
    ["Wien", 48.2085, 16.3721, "AT", "09", 1691468, "vienna|vienne|wien"],
    ["Wien", 40.1234, -80.1234, "US", "PA", 120, ""],
    ["München", 48.1374, 11.5755, "DE", "02", 1505005, "munich|muenchen|Muenchen"],
    ["Sankt Pölten", 48.2, 15.6333, "AT", "03", 55000, "st polten|sankt poelten"],
    ["Tromsø", 69.6489, 18.9551, "NO", "54", 41915, "tromso|tromssa"],
    ["Reykjavík", 64.1355, -21.8954, "IS", "", 118918, "reykjavik"],
    ["Springfield", 37.2153, -93.2982, "US", "MO", 170188, ""],
    ["Springfield", 39.8017, -89.6437, "US", "PA", 114394, ""],
    // Invalid rows must be ignored.
    ["Kaputt", 200, 10, "XX", "", 50, ""],
    ["", 60, 20, "FI", "", 1, ""],
    [123, 60, 20, "FI", "", 1, ""],
    ["Ohne Koordinaten", "60", 20, "FI", "", 1, ""],
    ["Nicht genug Spalten", 60, 20],
  ],
};

test("foldPlaceText folds case, diacritics and special letters", () => {
  assert.equal(foldPlaceText("Tromsø"), "tromso");
  assert.equal(foldPlaceText("TROMSØ"), "tromso");
  assert.equal(foldPlaceText("Reykjavík"), "reykjavik");
  assert.equal(foldPlaceText("München"), "munchen");
  assert.equal(foldPlaceText("Straßburg"), "strassburg");
  assert.equal(foldPlaceText("København"), "kobenhavn");
  assert.equal(foldPlaceText("Åre"), "are");
  assert.equal(foldPlaceText("Ægir"), "aegir");
  assert.equal(foldPlaceText("Łódź"), "lodz");
  assert.equal(foldPlaceText("  St.  Pölten "), "st polten");
  assert.equal(foldPlaceText("Sankt-Pölten"), "sankt polten");
  assert.equal(foldPlaceText("Roavvenjárga"), "roavvenjarga");
  assert.equal(foldPlaceText("   "), "");
});

test("buildPlaceIndex validates rows, admin regions and aliases", () => {
  const index = buildPlaceIndex(raw);
  assert.equal(index.meta.source, "GeoNames");
  assert.equal(index.meta.license, "CC BY 4.0");
  assert.equal(index.meta.snapshot, "2026-12-25");
  assert.equal(index.admin1["DE.02"], "Bayern");
  assert.equal(index.places.length, 8);

  const munich = index.places.find((place) => place.name === "München");
  assert.ok(munich);
  assert.equal(munich!.lat, 48.1374);
  assert.equal(munich!.country, "DE");
  assert.equal(munich!.population, 1505005);
  assert.equal(munich!.normName, "munchen");
  // Duplicate alias (different case) is removed, the fold-equal main name is not repeated.
  assert.deepEqual(munich!.aliases, ["munich", "muenchen"]);

  const wien = index.places.find((place) => place.name === "Wien" && place.country === "AT");
  assert.ok(wien);
  assert.deepEqual(wien!.aliases, ["vienna", "vienne"]);

  assert.equal(buildPlaceIndex(raw).places.length, 8, "deterministic parsing");

  assert.throws(() => buildPlaceIndex(null), /ungültiges Format/);
  assert.throws(() => buildPlaceIndex([]), /ungültiges Format/);
  assert.throws(() => buildPlaceIndex({ places: "nein" }), /keine Ortsdaten/);
  assert.throws(() => buildPlaceIndex({ places: [] }), /keine gültigen Orte/);
  assert.throws(() => buildPlaceIndex({ places: [["Kaputt", 200, 10]] }), /keine gültigen Orte/);
});

test("searchPlaces ranks exact names before aliases, prefixes and substrings", () => {
  const index = buildPlaceIndex(raw);
  assert.equal(MIN_PLACE_QUERY_LENGTH, 2);
  assert.equal(PLACE_SEARCH_LIMIT, 8);

  // Exact primary name wins over the alias of another place and is sorted by population.
  const wien = searchPlaces(index, "wien");
  assert.equal(wien.length, 2);
  assert.equal(wien[0].name, "Wien");
  assert.equal(wien[0].country, "AT");
  assert.equal(wien[0].admin1Name, "Bundesland Wien");
  assert.equal(wien[1].country, "US");
  assert.equal(wien[1].admin1Name, "Pennsylvania");

  // Aliases find the German display names.
  assert.equal(searchPlaces(index, "Vienna")[0].name, "Wien");
  assert.equal(searchPlaces(index, "vienne")[0].name, "Wien");
  for (const query of ["München", "munchen", "muenchen", "MUNICH"]) {
    const top = searchPlaces(index, query)[0];
    assert.equal(top.name, "München", query);
    assert.equal(top.admin1Name, "Bayern", query);
  }

  // Folded main names handle Nordic diacritics without aliases.
  assert.equal(searchPlaces(index, "tromso")[0].name, "Tromsø");
  assert.equal(searchPlaces(index, "Tromsø")[0].name, "Tromsø");
  assert.equal(searchPlaces(index, "tromssa")[0].name, "Tromsø");
  assert.equal(searchPlaces(index, "reykjavik")[0].name, "Reykjavík");
  assert.equal(searchPlaces(index, "reykjavik")[0].admin1Name, "");

  // Prefix, word start and substring.
  assert.equal(searchPlaces(index, "sankt")[0].name, "Sankt Pölten");
  assert.equal(searchPlaces(index, "polten")[0].name, "Sankt Pölten");
  assert.equal(searchPlaces(index, "poelten")[0].name, "Sankt Pölten");
  assert.equal(searchPlaces(index, "lten")[0].name, "Sankt Pölten");
  assert.equal(searchPlaces(index, "SPRING")[0].name, "Springfield");
  assert.equal(searchPlaces(index, "spring")[0].population, 170188);

  // Too short, unknown and empty queries return no results.
  assert.deepEqual(searchPlaces(index, ""), []);
  assert.deepEqual(searchPlaces(index, "w"), []);
  assert.deepEqual(searchPlaces(index, "   "), []);
  assert.deepEqual(searchPlaces(index, "xyzxyz"), []);

  // Limits are respected and tie sorting uses population.
  assert.equal(searchPlaces(index, "springfield", 1).length, 1);
  assert.equal(searchPlaces(index, "springfield", 1)[0].population, 170188);
  const limited = searchPlaces(index, "springfield", 2);
  assert.equal(limited.length, 2);
  assert.ok(limited[0].population >= limited[1].population);
  assert.equal(searchPlaces(index, "springfield", 0).length, 2);
});

test("bundled places.json is valid GeoNames data and contains aurora places", () => {
  const text = fs.readFileSync(new URL("../public/data/places.json", import.meta.url), "utf8");
  const parsed = JSON.parse(text) as unknown;
  const index: PlaceIndex = buildPlaceIndex(parsed);
  assert.ok(index.places.length > 70000, `places ${index.places.length}`);
  assert.equal(index.meta.source, "GeoNames");
  assert.equal(index.meta.license, "CC BY 4.0");
  assert.match(index.meta.url, /geonames\.org/);
  assert.equal(index.meta.count, index.places.length);
  assert.ok(Object.keys(index.admin1).length > 1000);
  assert.ok(text.length < 5_000_000, "compact JSON, lazy loaded once");

  const expectations: [string, string, string][] = [
    ["wien", "Wien", "AT"],
    ["vienna", "Wien", "AT"],
    ["münchen", "München", "DE"],
    ["muenchen", "München", "DE"],
    ["munich", "München", "DE"],
    ["kopenhagen", "Kopenhagen", "DK"],
    ["copenhagen", "Kopenhagen", "DK"],
    ["tromso", "Tromsø", "NO"],
    ["tromsø", "Tromsø", "NO"],
    ["rovaniemi", "Rovaniemi", "FI"],
    ["reykjavik", "Reykjavík", "IS"],
    ["helsingfors", "Helsinki", "FI"],
    ["abisko", "Abisko", "SE"],
    ["kilpisjärvi", "Kilpisjärvi", "FI"],
    ["kilpisjaervi", "Kilpisjärvi", "FI"],
  ];
  for (const [query, name, country] of expectations) {
    const top = searchPlaces(index, query)[0];
    assert.ok(top, `kein Treffer für ${query}`);
    assert.equal(top.name, name, query);
    assert.equal(top.country, country, query);
    assert.ok(top.lat >= -90 && top.lat <= 90, `${query}: Breite`);
    assert.ok(top.lon >= -180 && top.lon <= 180, `${query}: Länge`);
  }

  const munich = searchPlaces(index, "münchen")[0];
  assert.equal(munich.admin1Name, "Bayern");
  assert.ok(munich.lat > 47 && munich.lat < 49);
  assert.ok(munich.lon > 10 && munich.lon < 13);

  const wien = searchPlaces(index, "wien")[0];
  assert.equal(wien.admin1Name, "Bundesland Wien");
  const tromso = searchPlaces(index, "tromso")[0];
  assert.equal(tromso.admin1Name, "Troms");

  // Ambiguous names return several places, sorted by population.
  const springfields = searchPlaces(index, "springfield");
  assert.ok(springfields.length >= 2);
  assert.ok(springfields.every((place) => place.name.startsWith("Springfield")));
  for (let i = 1; i < springfields.length; i++) {
    assert.ok(springfields[i - 1].population >= springfields[i].population);
  }
  assert.equal(springfields[0].country, "US");

  // Both an exact name ("Berlin") and alias ("Berliini") find the German capital.
  assert.equal(searchPlaces(index, "berlin")[0].country, "DE");
  assert.equal(searchPlaces(index, "berliini")[0].name, "Berlin");
  assert.equal(searchPlaces(index, "berliini")[0].country, "DE");
  assert.deepEqual(searchPlaces(index, "qqqqzzzz"), []);
});
