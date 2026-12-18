/**
 * Download SuperMAG 1-min indices locally and aggregate them to causal 5-min values.
 *
 * Data: SML, SMU, SME, SMLmlt, SMUmlt, station count (SMEnum), SMLr/SMLrmlt (24 MLT
 * sectors) and SMUr/SMUrmlt. The 5-min value at time T covers the 1-min samples in
 * (T - 5 min, T], so it uses only data that are available at T. OMNI 5-min timestamps
 * are aligned to the same 5-min UTC grid.
 *
 * SuperMAG data may not be redistributed (SuperMAG Rules of the Road). The compact
 * CSV files are written only to the local directory DIR (default /tmp/omni) and are
 * not copied into the repository.
 *
 * Usage:
 *   node scripts/fetch-supermag.mjs /tmp/omni
 *   node scripts/fetch-supermag.mjs /tmp/omni 2001-2018   # optional year range or list
 * Optional environment: SUPERMAG_LOGON (default: superhapi, the public example
 * logon used in the open SuperMAG HAPI client).
 */
import { writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const DIR = process.argv[2] ?? "/tmp/omni";
function parseYears(arg) {
  if (!arg) return [2001, 2002, 2003, 2004];
  const range = /^(\d{4})-(\d{4})$/.exec(arg);
  if (range) {
    const out = [];
    for (let y = Number(range[1]); y <= Number(range[2]); y++) out.push(y);
    return out;
  }
  return arg.split(",").map(Number).filter(Number.isFinite);
}
const YEARS = parseYears(process.argv[3]);
const LOGON = process.env.SUPERMAG_LOGON ?? "superhapi";
const BASE = "https://supermag.jhuapl.edu/services/indices.php";
const INDICES = "sml,smu,sme,smlr,smur,mltr,mlt,mlat,num";
const STEP_MS = 5 * 60 * 1000;
const CHUNK_DAYS = 20;
const FORCE = process.argv.includes("--force");

const finite = (x) => typeof x === "number" && Number.isFinite(x) && Math.abs(x) < 100000;

function mean(a) {
  return a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN;
}

function round(x, d = 3) {
  return Number.isFinite(x) ? Number(x.toFixed(d)) : "";
}

function newBin() {
  return {
    nCore: 0,
    sml: 0,
    smu: 0,
    sme: 0,
    sinMlt: 0,
    cosMlt: 0,
    nMlt: 0,
    sinMltU: 0,
    cosMltU: 0,
    nMltU: 0,
    nsta: 0,
    nSector: 0,
    smlNight: 0,
    smlDusk: 0,
    smlDawn: 0,
    smlDay: 0,
    smeNight: 0,
    smlNightMin: 0,
    nNightMin: 0,
  };
}

function addRow(bin, row) {
  const sml = row.SML;
  const smu = row.SMU;
  const sme = row.SME;
  if (finite(sml) && finite(smu) && finite(sme)) {
    bin.nCore++;
    bin.sml += sml;
    bin.smu += smu;
    bin.sme += sme;
  }
  if (finite(row.SMLmlt)) {
    const a = (row.SMLmlt / 24) * 2 * Math.PI;
    bin.sinMlt += Math.sin(a);
    bin.cosMlt += Math.cos(a);
    bin.nMlt++;
  }
  if (finite(row.SMUmlt)) {
    const a = (row.SMUmlt / 24) * 2 * Math.PI;
    bin.sinMltU += Math.sin(a);
    bin.cosMltU += Math.cos(a);
    bin.nMltU++;
  }
  if (finite(row.SMEnum)) bin.nsta += row.SMEnum;

  const sl = row.SMLr;
  const ml = row.SMLrmlt;
  const su = row.SMUr;
  if (Array.isArray(sl) && Array.isArray(ml) && ml.length === sl.length) {
    const night = [];
    const dusk = [];
    const dawn = [];
    const day = [];
    const nightSme = [];
    for (let j = 0; j < sl.length; j++) {
      const v = sl[j];
      const m = ml[j];
      if (!finite(v) || !finite(m)) continue;
      const smeJ = Array.isArray(su) && finite(su[j]) ? su[j] - v : NaN;
      if (m >= 22 || m < 2) {
        night.push(v);
        if (finite(smeJ)) nightSme.push(smeJ);
      } else if (m >= 18) dusk.push(v);
      else if (m >= 2 && m < 6) dawn.push(v);
      else day.push(v);
    }
    const nv = mean(night);
    const dv = mean(dusk);
    const av = mean(dawn);
    const yv = mean(day);
    const nsv = mean(nightSme);
    const nmin = night.length ? Math.min(...night) : NaN;
    if (finite(nv) && finite(dv) && finite(av) && finite(yv) && finite(nsv) && finite(nmin)) {
      bin.nSector++;
      bin.smlNight += nv;
      bin.smlDusk += dv;
      bin.smlDawn += av;
      bin.smlDay += yv;
      bin.smeNight += nsv;
      bin.smlNightMin += nmin;
      bin.nNightMin++;
    }
  }
}

async function fetchChunk(startMs, extentSec) {
  const start = new Date(startMs).toISOString().slice(0, 16);
  const url =
    `${BASE}?fmt=json&python&nohead&start=${start}` +
    `&extent=${String(extentSec).padStart(12, "0")}&logon=${LOGON}&indices=${INDICES}`;
  let lastErr;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 160)}`);
      if (!text.startsWith("[")) throw new Error(`Unerwartete Antwort: ${text.slice(0, 160)}`);
      return JSON.parse(text);
    } catch (e) {
      lastErr = e;
      if (attempt < 4) await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
  throw lastErr;
}

function toCsv(bins) {
  const header =
    "t_ms,sml,smu,sme,sml_mlt,smu_mlt,nsta,sml_night,sml_dusk,sml_dawn,sml_day,sme_night,sml_night_min";
  const lines = [header];
  const keys = Array.from(bins.keys()).sort((a, b) => a - b);
  for (const t of keys) {
    const b = bins.get(t);
    if (b.nCore < 3 || b.nSector < 3) continue;
    const smlMlt = b.nMlt ? ((Math.atan2(b.sinMlt, b.cosMlt) / (2 * Math.PI)) * 24 + 24) % 24 : NaN;
    const smuMlt = b.nMltU ? ((Math.atan2(b.sinMltU, b.cosMltU) / (2 * Math.PI)) * 24 + 24) % 24 : NaN;
    lines.push(
      [
        t,
        round(b.sml / b.nCore, 2),
        round(b.smu / b.nCore, 2),
        round(b.sme / b.nCore, 2),
        round(smlMlt, 3),
        round(smuMlt, 3),
        round(b.nsta / b.nCore, 1),
        round(b.smlNight / b.nSector, 2),
        round(b.smlDusk / b.nSector, 2),
        round(b.smlDawn / b.nSector, 2),
        round(b.smlDay / b.nSector, 2),
        round(b.smeNight / b.nSector, 2),
        round(b.smlNightMin / b.nNightMin, 2),
      ].join(","),
    );
  }
  return lines.join("\n") + "\n";
}

mkdirSync(DIR, { recursive: true });

for (const year of YEARS) {
  const outPath = join(DIR, `supermag_5min_${year}.csv`);
  if (!FORCE && existsSync(outPath)) {
    console.log("exists, skip", outPath);
    continue;
  }
  const yearStart = Date.UTC(year, 0, 1);
  const yearEnd = Date.UTC(year + 1, 0, 1);
  const bins = new Map();
  const chunkMs = CHUNK_DAYS * 86400 * 1000;
  let rows = 0;
  let chunks = 0;
  const started = Date.now();
  for (let start = yearStart; start < yearEnd; start += chunkMs) {
    const end = Math.min(start + chunkMs, yearEnd);
    const extent = Math.round((end - start) / 1000);
    const data = await fetchChunk(start, extent);
    for (const row of data) {
      if (typeof row.tval !== "number" || !Number.isFinite(row.tval)) continue;
      const t = Math.round(row.tval * 1000);
      if (t < start || t >= end) continue;
      // Causal 5-min bin: the minute at a 5-min boundary belongs to that boundary;
      // minutes just after a boundary belong to the next boundary.
      const binT = Math.ceil(t / STEP_MS) * STEP_MS;
      let b = bins.get(binT);
      if (!b) {
        b = newBin();
        bins.set(binT, b);
      }
      addRow(b, row);
      rows++;
    }
    chunks++;
    process.stdout.write(
      `\r${year}: chunk ${chunks} / ${Math.ceil((yearEnd - yearStart) / chunkMs)} (${rows} rows)   `,
    );
  }
  const csv = toCsv(bins);
  writeFileSync(outPath, csv);
  const lines = csv.trim().split("\n").length - 1;
  console.log(
    `\nwrote ${outPath}: ${lines} 5-min rows of ${rows} 1-min rows in ${((Date.now() - started) / 1000).toFixed(1)} s`,
  );
}
