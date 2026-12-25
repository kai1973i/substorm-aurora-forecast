#!/usr/bin/env node
/**
 * Builds public/data/places.json from the free GeoNames dump (CC BY 4.0).
 *
 * Sources (downloaded to GEONAMES_CACHE, default /tmp/geonames):
 *   - cities5000.zip: all cities with more than 5000 inhabitants or PPLA seats
 *   - XX.zip for NO, SE, FI, IS, GL, SJ, FO, AX: all populated places with population > 0
 *   - alternateNamesV2.zip: German display names and searchable alternate names
 *   - admin1CodesASCII.txt: region names, with German names when GeoNames has them
 *
 * The generated JSON uses compact rows
 *   [name, lat, lon, country, admin1, population, aliases]
 * where aliases is a "|"-separated list of folded lowercase names (or "").
 * The script needs Node 18+ and the `unzip` command.
 *
 * Usage: node scripts/build-places.mjs
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = process.env.GEONAMES_CACHE ?? "/tmp/geonames";
const OUT = path.join(ROOT, "public", "data", "places.json");
const BASE = "https://download.geonames.org/export/dump/";
const SNAPSHOT = process.env.GEONAMES_SNAPSHOT ?? new Date().toISOString().slice(0, 10);
const COUNTRY_CODES = ["NO", "SE", "FI", "IS", "GL", "SJ", "FO", "AX"];
const ALT_LANGS = ["de", "en", "sv", "fi", "nb", "nn", "no", "da", "is", "se"];
const MAX_ALIASES = 16;
const LATIN_NAME = /^[A-Za-zÀ-ÖØ-öø-ÿĀ-žŁłŒœẞßĦħİıĐđÐðÞþ' .-]+$/;
const CODE_LIKE = /^[A-Z0-9]{2,5}$/;

const FOLD_MAP = {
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

/** Must match foldPlaceText() in src/lib/place-search.ts. */
function fold(raw) {
  return raw
    .toLowerCase()
    .replace(/[ßøæœłđðþıħŧŋ]/g, (ch) => FOLD_MAP[ch])
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function validAltName(name) {
  if (!name || name.length < 2 || name.length > 48) return false;
  if (!LATIN_NAME.test(name)) return false;
  if (CODE_LIKE.test(name)) return false;
  return fold(name).length >= 2;
}

async function ensureDownloaded(fileName) {
  const target = path.join(CACHE, fileName);
  if (fs.existsSync(target) && fs.statSync(target).size > 0) return target;
  fs.mkdirSync(CACHE, { recursive: true });
  console.log(`Lade ${fileName} …`);
  const res = await fetch(BASE + fileName);
  if (!res.ok) throw new Error(`HTTP ${res.status} für ${BASE}${fileName}`);
  const buffer = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(target, buffer);
  return target;
}

/** Stream lines from a member inside a zip file (or a plain text file). */
async function* readLines(fileName, member) {
  const filePath = path.join(CACHE, fileName);
  const input = member
    ? spawn("unzip", ["-p", filePath, member], { stdio: ["ignore", "pipe", "inherit"] }).stdout
    : fs.createReadStream(filePath);
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  for await (const line of rl) yield line;
}

function chooseGermanName(candidates) {
  if (!candidates || candidates.length === 0) return null;
  const usable = candidates.filter((entry) => validAltName(entry.name));
  if (usable.length === 0) return null;
  const preferred = usable.find((entry) => entry.preferred);
  if (preferred) return preferred.name;
  const withDiacritics = usable.find((entry) => /[^\x00-\x7f]/.test(entry.name));
  return (withDiacritics ?? usable[0]).name;
}

function altPriority(lang) {
  const index = ALT_LANGS.indexOf(lang);
  return index < 0 ? ALT_LANGS.length : index;
}

async function main() {
  fs.mkdirSync(CACHE, { recursive: true });
  await ensureDownloaded("cities5000.zip");
  await ensureDownloaded("alternateNamesV2.zip");
  await ensureDownloaded("admin1CodesASCII.txt");
  for (const code of COUNTRY_CODES) await ensureDownloaded(`${code}.zip`);

  // 1. Admin1 codes: code -> ASCII name and GeoNames id (for German names).
  const adminBase = new Map();
  const adminGeonameIds = new Set();
  for await (const line of readLines("admin1CodesASCII.txt", null)) {
    const p = line.split("\t");
    if (p.length < 4 || !p[0] || !p[1]) continue;
    adminBase.set(p[0], { name: p[1], ascii: p[2] || p[1], geonameid: p[3] });
    if (p[3]) adminGeonameIds.add(p[3]);
  }

  // 2. Places: worldwide cities5000 plus populated places (>0 inhabitants) in the North.
  const places = [];
  const seenIds = new Set();
  const targetIds = new Set();

  async function collectPlaces(zip, member, extraFilter) {
    for await (const line of readLines(zip, member)) {
      const p = line.split("\t");
      if (p.length < 15) continue;
      const id = p[0];
      if (!id || seenIds.has(id)) continue;
      if (extraFilter && !extraFilter(p)) continue;
      const lat = Number.parseFloat(p[4]);
      const lon = Number.parseFloat(p[5]);
      const population = Number.parseInt(p[14] || "0", 10);
      if (!p[1] || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      if (lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;
      seenIds.add(id);
      targetIds.add(id);
      places.push({
        id,
        name: p[1],
        ascii: p[2] || p[1],
        lat: Number(lat.toFixed(4)),
        lon: Number(lon.toFixed(4)),
        country: p[8] || "",
        admin1: p[10] || "",
        population: Number.isFinite(population) && population > 0 ? population : 0,
      });
    }
  }

  await collectPlaces("cities5000.zip", "cities5000.txt", null);
  const worldwideCount = places.length;
  for (const code of COUNTRY_CODES) {
    await collectPlaces(`${code}.zip`, `${code}.txt`, (p) => p[6] === "P" && Number.parseInt(p[14] || "0", 10) > 0);
  }
  console.log(`Orte: ${worldwideCount} weltweit (cities5000) + ${places.length - worldwideCount} im Norden = ${places.length}`);

  // 3. Alternate names: collect searchable names and German display names.
  const altByPlace = new Map();
  const adminGerman = new Map();
  for await (const line of readLines("alternateNamesV2.zip", "alternateNamesV2.txt")) {
    const p = line.split("\t");
    if (p.length < 4) continue;
    const id = p[1];
    const lang = p[2];
    const name = (p[3] || "").trim();
    if (!id || !lang || !name) continue;
    if (p[6] === "1" || p[7] === "1") continue; // skip colloquial and historic names
    if (lang === "de" && adminGeonameIds.has(id) && validAltName(name)) {
      let list = adminGerman.get(id);
      if (!list) adminGerman.set(id, (list = []));
      list.push({ name, preferred: p[4] === "1" });
    }
    if (!targetIds.has(id) || !ALT_LANGS.includes(lang)) continue;
    if (!validAltName(name)) continue;
    let byLang = altByPlace.get(id);
    if (!byLang) altByPlace.set(id, (byLang = new Map()));
    let list = byLang.get(lang);
    if (!list) byLang.set(lang, (list = []));
    list.push({ name, preferred: p[4] === "1" });
  }

  // 4. Build compact rows.
  const rows = [];
  const usedAdmin1 = new Set();
  for (const place of places) {
    const byLang = altByPlace.get(place.id);
    const german = byLang ? chooseGermanName(byLang.get("de")) : null;
    const displayName = (german ?? place.name).trim();
    const normDisplay = fold(displayName);
    if (!normDisplay) continue;

    const candidates = [];
    const addCandidate = (text, priority) => {
      if (!validAltName(text)) return;
      const norm = fold(text);
      if (!norm || norm === normDisplay) return;
      candidates.push({ norm, priority });
    };
    addCandidate(place.name, 0);
    addCandidate(place.ascii, 1);
    if (byLang) {
      for (const lang of ALT_LANGS) {
        const list = [...(byLang.get(lang) ?? [])].sort(
          (a, b) => Number(b.preferred) - Number(a.preferred),
        );
        for (const entry of list) addCandidate(entry.name, 2 + altPriority(lang));
      }
    }
    candidates.sort((a, b) => a.priority - b.priority);
    const aliasSet = new Set();
    for (const candidate of candidates) {
      if (aliasSet.size >= MAX_ALIASES) break;
      aliasSet.add(candidate.norm);
    }
    const aliases = [...aliasSet].join("|");
    if (place.admin1) usedAdmin1.add(`${place.country}.${place.admin1}`);
    rows.push([displayName, place.lat, place.lon, place.country, place.admin1, place.population, aliases]);
  }

  rows.sort((a, b) => {
    const byName = fold(a[0]).localeCompare(fold(b[0]), "en");
    if (byName !== 0) return byName;
    if (a[3] !== b[3]) return a[3].localeCompare(b[3]);
    if (a[4] !== b[4]) return a[4].localeCompare(b[4]);
    return b[5] - a[5];
  });

  // 5. Admin1 names (German when available).
  const admin1 = {};
  for (const code of [...usedAdmin1].sort()) {
    const base = adminBase.get(code);
    if (!base) continue;
    let name = base.name;
    if (base.geonameid) {
      const german = adminGerman.get(base.geonameid);
      if (german && german.length > 0) {
        const sorted = [...german].sort((a, b) => Number(b.preferred) - Number(a.preferred));
        const preferred = sorted.find((entry) => entry.preferred) ?? sorted.find((entry) => /[^\x00-\x7f]/.test(entry.name)) ?? sorted[0];
        if (preferred) name = preferred.name;
      }
    }
    admin1[code] = name;
  }

  const data = {
    meta: {
      source: "GeoNames",
      url: "https://www.geonames.org/",
      license: "CC BY 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
      snapshot: SNAPSHOT,
      count: rows.length,
      fields: ["name", "lat", "lon", "country", "admin1", "population", "aliases"],
      note:
        "cities5000 weltweit sowie alle bewohnten Orte in NO, SE, FI, IS, GL, SJ, FO und AX; " +
        "deutsche Anzeigenamen und Alternativnamen aus GeoNames; aliases sind kleingeschrieben und gefaltet",
    },
    admin1,
    places: rows,
  };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const json = JSON.stringify(data);
  fs.writeFileSync(OUT, json + "\n");
  console.log(
    `Geschrieben: ${path.relative(ROOT, OUT)} · ${rows.length} Orte · ${(Buffer.byteLength(json) / 1e6).toFixed(2)} MB · ${Object.keys(admin1).length} Regionen`,
  );

  // Sample checks for key places.
  const foldQuery = (q) => fold(q);
  for (const sample of ["Wien", "München", "Kopenhagen", "Tromsø", "Rovaniemi", "Reykjavík", "Abisko", "Kilpisjärvi"]) {
    const q = foldQuery(sample);
    const hit = rows
      .filter((r) => fold(r[0]) === q || (r[6] && r[6].split("|").includes(q)))
      .sort((a, b) => b[5] - a[5])[0];
    if (!hit) throw new Error(`Probe fehlgeschlagen: ${sample} nicht gefunden`);
    console.log(`  ${sample} → ${hit[0]} (${hit[3]}${hit[4] ? `, ${admin1[`${hit[3]}.${hit[4]}`] ?? hit[4]}` : ""})`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
