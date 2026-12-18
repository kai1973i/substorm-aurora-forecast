/**
 * Convert the IMAGE FUV WIC auroral boundaries from AACGM to CGM coordinates
 * for the 7 sample days (2000-2002) of the satellite comparison.
 *
 * The main comparison script (scripts/check-oval-satellite.mts) uses the
 * generated table public/data/validation-oval-satellite-cgm.json so that
 * satellite and model are compared in the same magnetic coordinate system
 * (CGM, corrected geomagnetic).
 *
 * Method:
 *   - AACGM-v2 (Shepherd 2014) converts AACGM latitude/MLT to geographic
 *     coordinates at 110 km.
 *   - IGRF-14 field lines are traced to the centred dipole equatorial plane
 *     and mapped back along a dipole field line to 110 km (CGM definition,
 *     Hapgood 1992; Gustafsson et al. 1992).
 *   - CGM MLT uses the great-circle meridian through the point and the CGM
 *     pole (NASA OMNIWeb CGM definition).
 *
 * Requirements: gcc, tar, network access for the first run.
 * Run:  node scripts/convert-oval-satellite-coords.mjs
 * Env:  SAT_CACHE (default /tmp/oval-satellite), CGM_CACHE (default
 *       /tmp/oval-satellite-cgm), OUT (default
 *       public/data/validation-oval-satellite-cgm.json)
 */
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  loadSatelliteBoundaries,
  SAMPLE_DAYS,
  SELECTION_NOTE,
} from "./lib/oval-satellite-data.mjs";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const SAT_CACHE = process.env.SAT_CACHE ?? "/tmp/oval-satellite";
const CGM_CACHE = process.env.CGM_CACHE ?? "/tmp/oval-satellite-cgm";
const OUT =
  process.env.OUT ?? "public/data/validation-oval-satellite-cgm.json";

const ALTITUDE_KM = 110;
const AACGM_LIB_URL =
  "https://superdarn.thayer.dartmouth.edu/aacgm/c_aacgm_v2.7.tar";
const AACGM_COEFFS_URL =
  "https://superdarn.thayer.dartmouth.edu/aacgm/aacgm_coeffs-14.tar";

// IGRF-14 g10/g11/h11 for 2000: dipole north pole 79.5683 N, -71.5700 E.
const DIPOLE_POLE = { lat: 79.568324685, lon: -71.570022899 };
// NASA OMNIWeb CGM pole for 2000 at 110 km.
const CGM_POLE = { lat: 81.68, lon: 277.66 };

function ensureAacgmTools() {
  mkdirSync(CGM_CACHE, { recursive: true });
  const libTar = join(CGM_CACHE, "c_aacgm_v2.7.tar");
  const coeffsTar = join(CGM_CACHE, "aacgm_coeffs-14.tar");
  if (!existsSync(libTar)) {
    console.log(`Lade ${AACGM_LIB_URL}`);
    execFileSync("curl", ["-sL", "-o", libTar, AACGM_LIB_URL], {
      stdio: "inherit",
    });
  }
  if (!existsSync(coeffsTar)) {
    console.log(`Lade ${AACGM_COEFFS_URL}`);
    execFileSync("curl", ["-sL", "-o", coeffsTar, AACGM_COEFFS_URL], {
      stdio: "inherit",
    });
  }
  if (!existsSync(join(CGM_CACHE, "aacgmlib_v2.c"))) {
    execFileSync("tar", ["xf", libTar], { cwd: CGM_CACHE, stdio: "inherit" });
  }
  if (!existsSync(join(CGM_CACHE, "aacgm_coeffs-14-2000.asc"))) {
    execFileSync("tar", ["xf", coeffsTar], { cwd: CGM_CACHE, stdio: "inherit" });
  }
  // The IGRF-14 coefficient file starts in 1900, but the AACGM-v2 header
  // defaults to 1590. Patch the local copy so the 2000 coefficients load.
  const igrfHeader = join(CGM_CACHE, "igrflib.h");
  const header = readFileSync(igrfHeader, "utf8");
  const patched = header.replace(
    "#define IGRF_FIRST_EPOCH 1590",
    "#define IGRF_FIRST_EPOCH 1900",
  );
  if (patched !== header) writeFileSync(igrfHeader, patched);

  const binary = join(CGM_CACHE, "aacgm_to_cgm");
  const source = join(SCRIPT_DIR, "aacgm_to_cgm.c");
  const needsBuild =
    !existsSync(binary) ||
    statSync(binary).mtimeMs < statSync(source).mtimeMs;
  if (needsBuild) {
    console.log("Baue aacgm_to_cgm ...");
    execFileSync(
      "gcc",
      [
        "-O2",
        "-I.",
        "-o",
        "aacgm_to_cgm",
        source,
        "aacgmlib_v2.c",
        "igrflib.c",
        "astalglib.c",
        "mlt_v2.c",
        "rtime.c",
        "-lm",
      ],
      { cwd: CGM_CACHE, stdio: "inherit" },
    );
  }
  return binary;
}

const { ealb, palb, satelliteTimes } = await loadSatelliteBoundaries(SAT_CACHE);
const binary = ensureAacgmTools();

const inputLines = [];
const meta = [];
for (const t of satelliteTimes) {
  const d = new Date(t);
  const eLats = ealb.get(t);
  const pLats = palb.get(t);
  for (let i = 0; i < 24; i++) {
    const e = eLats[i];
    const p = pLats[i];
    if (!(e > 0 && p > 0 && p > e)) continue;
    const mlt = i + 0.5;
    const stamp = `${d.getUTCFullYear()} ${d.getUTCMonth() + 1} ${d.getUTCDate()} ${d.getUTCHours()} ${d.getUTCMinutes()} ${d.getUTCSeconds()}`;
    for (const [kind, lat] of [
      ["e", e],
      ["p", p],
    ]) {
      inputLines.push(`${stamp} ${lat.toFixed(4)} ${mlt.toFixed(4)}`);
      meta.push({ time: t, bin: i, kind });
    }
  }
}

console.log(`Konvertiere ${inputLines.length} Grenzpunkte AACGM -> CGM ...`);
const output = execFileSync(
  binary,
  [
    DIPOLE_POLE.lat.toFixed(9),
    DIPOLE_POLE.lon.toFixed(9),
    CGM_POLE.lat.toFixed(2),
    CGM_POLE.lon.toFixed(2),
  ],
  {
    input: inputLines.join("\n") + "\n",
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    env: {
      ...process.env,
      AACGM_v2_DAT_PREFIX: join(CGM_CACHE, "aacgm_coeffs-14-"),
      IGRF_COEFFS: join(CGM_CACHE, "igrf14coeffs.txt"),
    },
  },
);
const outputLines = output.trim().split("\n");
if (outputLines.length !== inputLines.length) {
  throw new Error(
    `Ausgabezeilen ${outputLines.length} != Eingabezeilen ${inputLines.length}`,
  );
}

const table = {};
let missing = 0;
for (let k = 0; k < meta.length; k++) {
  const { time, bin, kind } = meta[k];
  const parts = outputLines[k].trim().split(/\s+/);
  if (parts.length !== 2 || parts[0] === "NaN" || parts[1] === "NaN") {
    missing++;
    continue;
  }
  const lat = Number(parts[0]);
  const mlt = Number(parts[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(mlt)) {
    missing++;
    continue;
  }
  const key = String(time);
  const binKey = String(bin);
  table[key] ??= {};
  table[key][binKey] ??= {};
  table[key][binKey][kind] = [Math.round(lat * 100) / 100, Math.round(mlt * 100) / 100];
}

const result = {
  checkedAt: new Date().toISOString(),
  description:
    "Umrechnung der IMAGE-FUV-WIC-Grenzen (AACGM) in korrigierte geomagnetische Koordinaten (CGM) für die 7 Stichprobentage 2000-2002 des Satellitenvergleichs.",
  period: {
    days: SAMPLE_DAYS,
    selection: SELECTION_NOTE,
  },
  sources: {
    satellite:
      "Chisham, G. (2022): Ionospheric boundaries derived from IMAGE satellite mission data (May 2000 - October 2002) - VERSION 2.0. NERC EDS UK Polar Data Centre, doi:10.5285/fa592594-93e0-4ee1-8268-b031ce21c3ca",
    aacgm:
      "Shepherd, S. G. (2014): Altitude-adjusted corrected geomagnetic coordinates: Definition and functional approximations, J. Geophys. Res. Space Physics, 119, 7501-7521, doi:10.1002/2014JA020264; AACGM-v2 C library v2.7 and coefficients aacgm_coeffs-14",
    igrf:
      "IGRF-14 (International Geomagnetic Reference Field, 14th generation), coefficients igrf14coeffs.txt from the AACGM-v2 distribution",
    cgm:
      "Hapgood, M. A. (1992): Space physics coordinate transformations: A user guide, Planet. Space Sci., 40, 711-717; Gustafsson, G., Papitashvili, N. E., Papitashvili, V. O. (1992): A revised corrected geomagnetic coordinate system for epochs 1985 and 1990, J. Atmos. Terr. Phys., 54, 1609-1631; NASA OMNIWeb CGM service (https://omniweb.gsfc.nasa.gov/vitmo/cgm.html)",
  },
  method: {
    satelliteCoordinates: "AACGM latitude and MLT (1-h MLT bins, bin centres 00:30 ... 23:30 MLT)",
    targetCoordinates: "CGM latitude and CGM MLT",
    altitudeKm: ALTITUDE_KM,
    conversion: [
      "AACGM MLT -> AACGM longitude with AACGM-v2 (inv_MLTConvertYMDHMS_v2).",
      "AACGM latitude/longitude at 110 km -> geographic (geodetic) with AACGM_v2_Convert(..., A2G).",
      "Geographic -> geocentric WGS84; trace the IGRF-14 field line to the centred dipole equatorial plane; map back along a dipole field line to 110 km to get CGM latitude. CGM longitude is the dipole longitude of the crossing.",
      "CGM MLT from the great-circle meridian through the point and the CGM pole, using the Sun position (same definition as NASA OMNIWeb CGM).",
    ],
    dipolePole: {
      lat: DIPOLE_POLE.lat,
      lon: DIPOLE_POLE.lon,
      note: "Centred dipole north pole for 2000 from IGRF-14 g10/g11/h11.",
    },
    cgmPole: {
      lat: CGM_POLE.lat,
      lon: CGM_POLE.lon,
      note: "North CGM pole for 2000 at 110 km from the NASA OMNIWeb CGM service.",
    },
    note: "Die Tabelle enthält für jeden Satellitenzeitpunkt und jedes gültige 1-h-MLT-Bin die CGM-Koordinaten der äquatorwärtigen (e) und polwärtigen (p) WIC-Grenze als [Breite, MLT], gerundet auf 0,01.",
  },
  counts: {
    satelliteRows: satelliteTimes.length,
    convertedBoundaries: meta.length,
    missingBoundaries: missing,
    tableRows: Object.keys(table).length,
  },
  table,
};

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(result) + "\n");
console.log(`Geschrieben: ${OUT}`);
console.log(
  `Zeilen: ${Object.keys(table).length}; Grenzpunkte: ${meta.length}; fehlend: ${missing}`,
);
