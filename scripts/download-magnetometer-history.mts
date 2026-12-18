/**
 * Download historical magnetometer data for the offline unrest-index check.
 *
 * FMI IMAGE: 1-minute X, stations KEV, KIL, IVA, MAS, PEL (CC BY 4.0).
 *   Source: https://space.fmi.fi/image/www/data_download.php (format=text2)
 *   Output: fmi_1min_YYYY.csv with columns t_ms,KEV,KIL,IVA,MAS,PEL
 *
 * USGS observatories BRW, CMO, DED: 1-minute X via INTERMAGNET HAPI
 *   (dataset=BRW|CMO|DED/best-avail/PT1M/xyzf, CC BY-NC 4.0, offline research only).
 *   DED starts in 2011; 2010 has BRW and CMO only.
 *   Output: usgs_1min_STATION_YYYY.csv with columns t_ms,X
 *
 * The files are written only to DIR (default /tmp/omni) and are not part of the repository.
 * Complete files are skipped unless --force is given. Partial downloads are written to a
 * temporary file first and renamed only after all requests for that file succeeded.
 *
 * Usage:
 *   node --experimental-strip-types scripts/download-magnetometer-history.mts
 *   node --experimental-strip-types scripts/download-magnetometer-history.mts /tmp/omni 2010-2018
 *   node --experimental-strip-types scripts/download-magnetometer-history.mts /tmp/omni --force
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const FORCE = args.includes("--force");
const positional = args.filter((a) => !a.startsWith("--"));
const DIR = positional[0] ?? "/tmp/omni";
const YEARS = parseYears(positional[1]);

const FMI_STATIONS = ["KEV", "KIL", "IVA", "MAS", "PEL"];
const FMI_COORDS = [
  { station: "KEV", lat: 69.76, lon: 27.01 },
  { station: "KIL", lat: 69.46, lon: 23.7 },
  { station: "IVA", lat: 69.02, lon: 20.79 },
  { station: "MAS", lat: 68.56, lon: 27.29 },
  { station: "PEL", lat: 66.9, lon: 24.08 },
];
const USGS_STATIONS = [
  { station: "BRW", firstYear: 2010 },
  { station: "CMO", firstYear: 2010 },
  { station: "DED", firstYear: 2011 },
];
const MIN_COMPLETE_FRACTION = 0.9;
const CONCURRENCY = 4;

function parseYears(arg) {
  if (!arg) return Array.from({ length: 9 }, (_, i) => 2010 + i);
  const range = /^(\d{4})-(\d{4})$/.exec(arg);
  if (range) {
    const out = [];
    for (let y = Number(range[1]); y <= Number(range[2]); y++) out.push(y);
    return out;
  }
  return arg.split(",").map(Number).filter(Number.isFinite);
}

if (YEARS.length === 0 || YEARS.some((y) => y < 2010 || y > 2018)) {
  throw new Error("Erlaubte Jahre: 2010-2018 (als 2010-2018 oder Liste).");
}

const yearMinutes = (year) => ((year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365) * 1440;
const formatValue = (v) => (Number.isInteger(v) ? `${v}.0` : String(v));

function rowsInFile(path) {
  try {
    const lines = readFileSync(path, "utf8").trim().split(/\r?\n/);
    return Math.max(0, lines.length - 1);
  } catch {
    return 0;
  }
}

function isComplete(path, year) {
  if (!existsSync(path)) return false;
  const need = Math.floor(yearMinutes(year) * MIN_COMPLETE_FRACTION);
  return rowsInFile(path) >= need;
}

function writeAtomic(path, text) {
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

async function fetchText(url, { timeoutMs = 90_000, attempts = 4 } = {}) {
  let lastErr;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 160)}`);
      return text;
    } catch (err) {
      lastErr = err;
      if (attempt < attempts) await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
  throw lastErr;
}

async function runPool(tasks, concurrency, worker) {
  const results = new Array(tasks.length);
  let next = 0;
  async function runner() {
    while (true) {
      const i = next++;
      if (i >= tasks.length) return;
      results[i] = await worker(tasks[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, runner));
  return results;
}

function formatDate(d) {
  return d.toISOString().slice(0, 10).replaceAll("-", "");
}

function parseFmiChunk(text, year) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
  if (lines.length === 1 && /no data/i.test(lines[0])) return [];
  if (lines.length < 2) throw new Error(`Leere FMI-Antwort: ${text.slice(0, 100)}`);
  const h = lines[0].trim().split(/\s+/).map(Number);
  if (h.length < 6 + 3 * FMI_STATIONS.length) {
    throw new Error(`Unerwarteter FMI-Kopf: ${lines[0].slice(0, 120)}`);
  }
  const order = [];
  for (let i = 6; i + 1 < h.length; i += 3) {
    const lat = h[i];
    const lon = h[i + 1];
    const best = FMI_COORDS.reduce((a, b) =>
      (a.lat - lat) ** 2 + (a.lon - lon) ** 2 <= (b.lat - lat) ** 2 + (b.lon - lon) ** 2 ? a : b,
    );
    order.push(best.station);
  }
  if (order.length !== FMI_STATIONS.length) {
    throw new Error(`FMI-Stationen unvollständig: ${order.join(",")}`);
  }
  const rows = [];
  for (let k = 1; k < lines.length; k++) {
    const p = lines[k].trim().split(/\s+/);
    if (p.length < 6 + 3 * order.length) continue;
    const t = Date.UTC(
      Number(p[0]), Number(p[1]) - 1, Number(p[2]),
      Number(p[3]), Number(p[4]), Number(p[5]),
    );
    if (!Number.isFinite(t) || new Date(t).getUTCFullYear() !== year) continue;
    const vals = Object.fromEntries(FMI_STATIONS.map((s) => [s, ""]));
    let any = false;
    for (let j = 0; j < order.length; j++) {
      const v = Number(p[6 + 3 * j]);
      if (Number.isFinite(v) && v < 90000) {
        vals[order[j]] = formatValue(v);
        any = true;
      }
    }
    if (any) rows.push([t, vals]);
  }
  return rows;
}

async function downloadFmiYear(year) {
  const out = `${DIR}/fmi_1min_${year}.csv`;
  if (!FORCE && isComplete(out, year)) {
    console.log(`skip (complete): ${out}`);
    return;
  }
  // The archive serves 10-day blocks on a grid anchored at 2010-01-01. Other start
  // dates can return "No data", so use that grid and filter rows to the target year.
  const tenDays = 10 * 86400 * 1000;
  const anchor = Date.UTC(2010, 0, 1);
  const yearStart = Date.UTC(year, 0, 1);
  const yearEnd = Date.UTC(year + 1, 0, 1);
  const firstStart = anchor + Math.floor((yearStart - anchor) / tenDays) * tenDays;
  const chunks = [];
  for (let t = firstStart; t < yearEnd; t += tenDays) chunks.push(new Date(t));
  const started = Date.now();
  let done = 0;
  // Sequential requests: the FMI archive can answer "No data" when hit in parallel.
  const results = await runPool(chunks, 1, async (d) => {
    const url =
      `https://space.fmi.fi/image/www/data_download.php?starttime=${formatDate(d)}` +
      `&length=14400&format=text2&stations=KEV_KIL_IVA_MAS_PEL&sample_rate=60`;
    const text = await fetchText(url, { timeoutMs: 120_000, attempts: 4 });
    const rows = parseFmiChunk(text, year);
    done++;
    if (chunks.length < 10 || done % Math.max(1, Math.floor(chunks.length / 5)) === 0 || done === chunks.length) {
      console.log(`FMI ${year}: ${done}/${chunks.length} chunks`);
    }
    return rows;
  });
  const byTime = new Map();
  for (const rows of results) for (const [t, vals] of rows) byTime.set(t, vals);
  const times = Array.from(byTime.keys()).sort((a, b) => a - b);
  const need = Math.floor(yearMinutes(year) * MIN_COMPLETE_FRACTION);
  if (times.length < need) {
    throw new Error(`FMI ${year}: nur ${times.length} Zeilen, mindestens ${need} erwartet`);
  }
  const lines = [`t_ms,${FMI_STATIONS.join(",")}`];
  for (const t of times) {
    const vals = byTime.get(t);
    lines.push(`${t},${FMI_STATIONS.map((s) => vals[s]).join(",")}`);
  }
  writeAtomic(out, lines.join("\n") + "\n");
  console.log(
    `wrote ${out}: ${times.length} rows in ${((Date.now() - started) / 1000).toFixed(1)} s`,
  );
}

function parseHapiMonth(text, startMs, endMs) {
  const trimmed = text.trim();
  if (trimmed.startsWith("{")) {
    let info;
    try { info = JSON.parse(trimmed); } catch { /* treat as error below */ }
    if (info?.status?.code === 1405) return [];
    throw new Error(`HAPI-Fehler: ${info?.status?.message ?? trimmed.slice(0, 160)}`);
  }
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    const s = line.trim();
    if (!s || s.startsWith("#")) continue;
    const p = s.split(",");
    if (p.length < 2) continue;
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(p[0]);
    if (!m) continue;
    const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
    const v = Number(p[1]);
    if (!Number.isFinite(t) || t < startMs || t >= endMs) continue;
    if (!Number.isFinite(v) || Math.abs(v) >= 90000 || v === 99999) continue;
    rows.push([t, v]);
  }
  return rows;
}

async function downloadHapiYear(station, year) {
  const out = `${DIR}/usgs_1min_${station}_${year}.csv`;
  if (!FORCE && isComplete(out, year)) {
    console.log(`skip (complete): ${out}`);
    return;
  }
  const months = [];
  for (let m = 0; m < 12; m++) {
    months.push({
      start: Date.UTC(year, m, 1),
      end: Date.UTC(year, m + 1, 1),
    });
  }
  const started = Date.now();
  let done = 0;
  const results = await runPool(months, CONCURRENCY, async (month) => {
    const start = new Date(month.start).toISOString().slice(0, 16) + ":00Z";
    const stop = new Date(month.end).toISOString().slice(0, 16) + ":00Z";
    const url =
      `https://imag-data.bgs.ac.uk/GIN_V1/hapi/data?dataset=${station}/best-avail/PT1M/xyzf` +
      `&parameters=Field_Vector&start=${start}&stop=${stop}&format=csv`;
    const text = await fetchText(url, { timeoutMs: 90_000, attempts: 5 });
    const rows = parseHapiMonth(text, month.start, month.end);
    done++;
    if (months.length < 10 || done % 3 === 0 || done === months.length) {
      console.log(`HAPI ${station} ${year}: ${done}/${months.length} months`);
    }
    return rows;
  });
  const byTime = new Map();
  for (const rows of results) for (const [t, v] of rows) byTime.set(t, v);
  const times = Array.from(byTime.keys()).sort((a, b) => a - b);
  const need = Math.floor(yearMinutes(year) * MIN_COMPLETE_FRACTION);
  if (times.length < need) {
    throw new Error(`HAPI ${station} ${year}: nur ${times.length} Zeilen, mindestens ${need} erwartet`);
  }
  const lines = ["t_ms,X"];
  for (const t of times) lines.push(`${t},${formatValue(byTime.get(t))}`);
  writeAtomic(out, lines.join("\n") + "\n");
  console.log(
    `wrote ${out}: ${times.length} rows in ${((Date.now() - started) / 1000).toFixed(1)} s`,
  );
}

mkdirSync(DIR, { recursive: true });
console.log(`target: ${DIR}, years: ${YEARS[0]}-${YEARS[YEARS.length - 1]}, force: ${FORCE}`);

for (const year of YEARS) {
  await downloadFmiYear(year);
}
for (const { station, firstYear } of USGS_STATIONS) {
  for (const year of YEARS) {
    if (year < firstYear) continue;
    await downloadHapiYear(station, year);
  }
}
console.log("ALL DONE");
