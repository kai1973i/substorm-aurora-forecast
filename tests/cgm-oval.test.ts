import test from "node:test";
import assert from "node:assert/strict";
import {
  CGM_EPOCH_YEAR,
  cgmLatitudeDeg,
  geodeticToGeocentric,
  mltHoursAtPoint,
  sphericalUnitVector,
} from "../src/lib/cgm.ts";
import { computeLocalSky, isValidCoordinates } from "../src/lib/local-sky.ts";
import { classifyOvalPosition } from "../src/lib/oval-position.ts";
import {
  STARKOV_AL_MAX,
  STARKOV_AL_MIN,
  starkovBoundaryLatitude,
} from "../src/lib/auroral-oval.ts";
import {
  computeOvalReach,
  formatOvalReachCompact,
  formatOvalReachLong,
} from "../src/lib/oval-threshold.ts";
import {
  firstClearDarkGap,
  formatNightDayLabel,
  formatNightWindowRange,
  formatUtcClock,
  formatWindowHours,
  type NightWindow,
  type NightWindowsResult,
} from "../src/lib/night-windows.ts";

test("CGM table interpolates epoch-2025 latitude and handles longitude wrap", () => {
  assert.equal(CGM_EPOCH_YEAR, 2025);
  const point = geodeticToGeocentric(60.17, 24.94);
  assert.ok(point !== null);
  assert.ok(point!.latDeg < 60.17 && point!.latDeg > 59.9);

  const helsinki = cgmLatitudeDeg(60.17, 24.94);
  assert.ok(helsinki !== null);
  assert.ok(Math.abs(helsinki! - 56.91) < 0.15, `Helsinki CGM ${helsinki}`);
  assert.ok(helsinki! < 57.5, "CGM differs from the old dipole latitude (~57.8)");

  const tromso = cgmLatitudeDeg(69.65, 18.96);
  assert.ok(tromso !== null && Math.abs(tromso - 67.04) < 0.4, `Tromso CGM ${tromso}`);
  const munich = cgmLatitudeDeg(48.14, 11.58);
  assert.ok(munich !== null && Math.abs(munich - 43.19) < 0.5, `Munich CGM ${munich}`);

  const reykjavik = cgmLatitudeDeg(64.15, -21.94);
  assert.ok(reykjavik !== null && reykjavik > 63 && reykjavik < 65, `Reykjavik CGM ${reykjavik}`);
  assert.ok(cgmLatitudeDeg(60, -1) !== null, "negative longitude wraps into the 0..360 table");
  assert.equal(cgmLatitudeDeg(60.17, 384.94), null, "longitude outside -180..180 is rejected");
  assert.equal(cgmLatitudeDeg(10, 20), null, "below 20 deg N is outside the table");
  assert.equal(cgmLatitudeDeg(Number.NaN, 20), null);
  assert.equal(cgmLatitudeDeg(60, 20), cgmLatitudeDeg(60, 20));
  assert.equal(geodeticToGeocentric(95, 0), null);
});

test("CGM MLT follows the sun: 12 facing the Sun, +1 h per UT hour, midnight near 22 UT Helsinki", () => {
  const winter = Date.UTC(2025, 11, 21, 22, 0, 0);
  const a = computeLocalSky(60.17, 24.94, winter, null);
  assert.ok(a !== null);
  assert.equal(a!.coordSystem, "cgm");
  assert.ok(Math.abs(a!.gmLat - 56.91) < 0.15);
  const toMidnight = Math.min(a!.mlt, 24 - a!.mlt);
  assert.ok(toMidnight < 0.75, `MLT at 22 UT should be near midnight, got ${a!.mlt}`);

  const b = computeLocalSky(60.17, 24.94, winter + 3_600_000, null);
  assert.ok(b !== null);
  // About 1 h per UT hour; the small offset comes from the Sun's declination change.
  assert.ok(Math.abs(((a!.mlt + 1) % 24) - b!.mlt) < 0.05, "MLT advances ~1 h per UT hour");

  const dec25 = computeLocalSky(60.17, 24.94, Date.UTC(2026, 11, 25, 20, 13, 0), null);
  assert.ok(dec25 !== null);
  assert.ok(Math.abs(dec25!.mlt - 22.395) < 0.15, `MLT at 20:13 UT: ${dec25!.mlt}`);

  // Vector form directly: an equinox-like sun and a point on the same meridian as the pole.
  const poleLat = 83.71;
  const poleLon = 276.51;
  const point = sphericalUnitVector(40, poleLon + 30);
  const mlt = mltHoursAtPoint(point, poleLat, poleLon, 0, poleLon + 30);
  assert.ok(mlt !== null);
  assert.ok(mlt! >= 0 && mlt! < 24);
  assert.equal(mltHoursAtPoint({ x: 0, y: 0, z: 1 }, 90, 0, 0, 0), null);
});

test("low and southern latitudes fall back to the dipole approximation", () => {
  const winter = Date.UTC(2025, 11, 21, 22, 0, 0);
  const low = computeLocalSky(10, 20, winter, null);
  assert.ok(low !== null);
  assert.equal(low!.coordSystem, "dipole");
  assert.ok(Math.abs(low!.gmLat - 9.43) < 0.3, `low latitude dipole ${low!.gmLat}`);
  assert.ok(low!.mlt >= 0 && low!.mlt < 24);

  const south = computeLocalSky(-45, 170, winter, null);
  assert.ok(south !== null);
  assert.equal(south!.coordSystem, "dipole");
  assert.ok(south!.gmLat < -40, `southern dipole gmLat ${south!.gmLat}`);
  assert.ok(south!.mlt >= 0 && south!.mlt < 24);

  assert.equal(isValidCoordinates(60.17, 24.94), true);
  assert.equal(computeLocalSky(95, 0, winter, null), null);
});

test("oval position is classified in plain language, including outside and southern limits", () => {
  const main = 67.09;
  const diffuse = 64.96;
  const poleward = 74;
  const base = { lat: 60.17, mainBoundary: main, diffuseBoundary: diffuse, polewardBoundary: poleward };

  const outside = classifyOvalPosition({ ...base, gmLat: 56.91 });
  assert.equal(outside.zone, "outside");
  assert.ok(outside.distanceDeg !== null && Math.abs(outside.distanceDeg - 8.05) < 0.01);
  assert.match(outside.headline, /^8,0° äquatorwärts der diffusen Grenze$/);
  assert.match(outside.detail, /außerhalb des Polarlicht-Ovals/);
  assert.doesNotMatch(outside.detail, /Diffuses Polarlicht ist möglich/);

  const diffuseZone = classifyOvalPosition({ ...base, gmLat: 65.5 });
  assert.equal(diffuseZone.zone, "diffuse");
  assert.match(diffuseZone.headline, /^Im diffusen Bereich$/);
  assert.match(diffuseZone.detail, /1,6° äquatorwärts der Hauptgrenze/);

  const inside = classifyOvalPosition({ ...base, gmLat: 67.5 });
  assert.equal(inside.zone, "main");
  assert.equal(inside.headline, "Im Hauptoval");
  assert.equal(inside.distanceDeg, null);

  const above = classifyOvalPosition({ ...base, gmLat: 75 });
  assert.equal(above.zone, "poleward");
  assert.ok(above.distanceDeg !== null && Math.abs(above.distanceDeg - 1) < 1e-9);
  assert.equal(above.headline, "1,0° polwärts der polwärtigen Grenze");
  assert.match(above.detail, /polwärts des Hauptovals/);

  const noPoleward = classifyOvalPosition({ ...base, polewardBoundary: null, gmLat: 75 });
  assert.equal(noPoleward.zone, "main");

  const south = classifyOvalPosition({ ...base, lat: -45, gmLat: -48.55 });
  assert.equal(south.zone, "unavailable");
  assert.match(south.headline, /Südhalbkugel/);
  assert.match(south.detail, /keine Aussage/);

  const missingLat = classifyOvalPosition({ ...base, gmLat: Number.NaN });
  assert.equal(missingLat.zone, "unavailable");

  const missingBounds = classifyOvalPosition({
    ...base,
    gmLat: 65,
    mainBoundary: null,
    diffuseBoundary: null,
  });
  assert.equal(missingBounds.zone, "unavailable");
  assert.match(missingBounds.detail, /Ovalgrenzen/);
});

function makeWindow(
  startMs: number,
  endMs: number,
  startsNow: boolean,
  hours: number,
): NightWindow {
  return {
    startMs,
    endMs,
    hours,
    startsNow,
    minCloudPct: 10,
    maxCloudPct: 40,
    meanCloudPct: 25,
    maxPrecipMm: 0,
    maxPrecipProbPct: 10,
    minApparentTempC: -5,
    maxApparentTempC: -2,
    maxWindKmh: 12,
    moonAltMidDeg: 10,
    moonIllumination: 20,
    moonStirs: false,
  };
}

test("next clear dark gap and its formatters cover now, upcoming, none and missing data", () => {
  const nowMs = Date.UTC(2026, 0, 10, 18, 0);
  const start = Date.UTC(2026, 0, 10, 22, 0);
  const end = Date.UTC(2026, 0, 11, 1, 0);
  const upcoming = makeWindow(start, end, false, 3);

  assert.deepEqual(firstClearDarkGap(null), { state: "no_data", window: null });
  const withoutHourly = {
    windows: [],
    totalWindows: 0,
    hasHourlyData: false,
    twilight: { state: "never_dark" },
  } as unknown as NightWindowsResult;
  assert.deepEqual(firstClearDarkGap(withoutHourly), { state: "no_data", window: null });
  const none = {
    windows: [],
    totalWindows: 0,
    hasHourlyData: true,
    twilight: { state: "normal" },
  } as unknown as NightWindowsResult;
  assert.deepEqual(firstClearDarkGap(none), { state: "none", window: null });
  const neverDark = {
    windows: [],
    totalWindows: 0,
    hasHourlyData: true,
    twilight: { state: "never_dark" },
  } as unknown as NightWindowsResult;
  assert.deepEqual(firstClearDarkGap(neverDark), { state: "never_dark", window: null });

  const upcomingResult = {
    windows: [upcoming],
    hasHourlyData: true,
    twilight: { state: "normal" },
  } as unknown as NightWindowsResult;
  assert.deepEqual(firstClearDarkGap(upcomingResult), { state: "upcoming", window: upcoming });

  const running = makeWindow(nowMs - 3_600_000, nowMs + 2 * 3_600_000, true, 2);
  const nowResult = {
    windows: [running, upcoming],
    hasHourlyData: true,
    twilight: { state: "normal" },
  } as unknown as NightWindowsResult;
  assert.deepEqual(firstClearDarkGap(nowResult), { state: "now", window: running });

  assert.equal(formatUtcClock(Date.UTC(2026, 0, 10, 22, 5)), "22:05");
  assert.equal(formatNightDayLabel(Date.UTC(2026, 0, 10, 23, 0), nowMs), "Heute");
  assert.equal(formatNightDayLabel(Date.UTC(2026, 0, 11, 0, 30), nowMs), "Morgen");
  assert.equal(formatNightDayLabel(Date.UTC(2026, 0, 12, 0, 0), nowMs), "12.01.");
  assert.equal(formatNightWindowRange(upcoming, nowMs), "Heute 22:00 – Morgen 01:00 UTC");
  assert.equal(formatNightWindowRange(running, nowMs), "Jetzt bis 20:00 UTC");
  const sameDay = makeWindow(
    Date.UTC(2026, 0, 10, 20, 30),
    Date.UTC(2026, 0, 10, 23, 30),
    false,
    3,
  );
  assert.equal(formatNightWindowRange(sameDay, nowMs), "Heute 20:30–23:30 UTC");
  assert.equal(formatWindowHours(3), "3 h");
  assert.equal(formatWindowHours(2.5), "2,5 h");
});

function insideDiffuse(gmLat: number, al: number, mlt: number): boolean {
  return (
    gmLat >= starkovBoundaryLatitude(al, mlt, 2) - 1e-9 &&
    gmLat <= starkovBoundaryLatitude(al, mlt, 0) + 1e-9
  );
}

function insideMain(gmLat: number, al: number, mlt: number): boolean {
  return (
    gmLat >= starkovBoundaryLatitude(al, mlt, 1) - 1e-9 &&
    gmLat <= starkovBoundaryLatitude(al, mlt, 0) + 1e-9
  );
}

test("oval threshold scans the model range for diffuse light and main oval at the site", () => {
  assert.equal(STARKOV_AL_MIN, 18);
  assert.equal(STARKOV_AL_MAX, 650);
  // Helsinki CGM latitude at midnight MLT: diffuse light first at 449 nT, main oval beyond 650 nT.
  const helsinki = computeOvalReach({ lat: 60.17, gmLat: 56.91, mlt: 22.4 });
  assert.ok(helsinki);
  assert.equal(helsinki!.diffuse.state, "from");
  assert.equal(helsinki!.diffuse.alNt, 449);
  assert.equal(helsinki!.main.state, "beyond");
  assert.equal(helsinki!.main.alNt, null);
  assert.equal(helsinki!.mltHours, 22.4);
  assert.equal(insideDiffuse(56.91, helsinki!.diffuse.alNt!, 22.4), true);
  assert.equal(insideDiffuse(56.91, helsinki!.diffuse.alNt! - 1, 22.4), false);
  assert.equal(insideMain(56.91, STARKOV_AL_MAX, 22.4), false);

  // Rovaniemi-like latitude: both thresholds exist; Reykjavik-like: diffuse 85, main 222 nT.
  const reykjavik = computeOvalReach({ lat: 64.15, gmLat: 64.2, mlt: 22.4 });
  assert.ok(reykjavik);
  assert.equal(reykjavik!.diffuse.alNt, 85);
  assert.equal(reykjavik!.main.alNt, 222);
  assert.equal(insideDiffuse(64.2, 85, 22.4), true);
  assert.equal(insideDiffuse(64.2, 84, 22.4), false);
  assert.equal(insideMain(64.2, 222, 22.4), true);
  assert.equal(insideMain(64.2, 221, 22.4), false);
  assert.equal(
    formatOvalReachCompact(reykjavik!),
    "Schwelle (Näherung, MLT 22,4 h): diffus ab ca. 85 nT · Hauptoval ab ca. 220 nT |AL|",
  );
  const reykjavikLong = formatOvalReachLong(reykjavik!, 120);
  assert.match(reykjavikLong, /MLT 22,4 h/);
  assert.match(reykjavikLong, /diffuses Licht ab ca\. 85 nT \|AL\|/);
  assert.match(reykjavikLong, /Hauptoval ab ca\. 220 nT \|AL\|/);
  assert.match(reykjavikLong, /Aktuell: 120 nT \|AL\|\./);
  assert.doesNotMatch(formatOvalReachLong(reykjavik!), /Aktuell/);

  // Tromsø-like latitude: diffuse light from 19 nT, main oval from 49 nT.
  const tromso = computeOvalReach({ lat: 69.65, gmLat: 67.04, mlt: 22.4 });
  assert.ok(tromso);
  assert.equal(tromso!.diffuse.state, "from");
  assert.equal(tromso!.diffuse.alNt, 19);
  assert.equal(insideDiffuse(67.04, 19, 22.4), true);
  assert.equal(insideDiffuse(67.04, 18, 22.4), false);
  assert.equal(tromso!.main.state, "from");
  assert.equal(tromso!.main.alNt, 49);
  assert.equal(insideMain(67.04, 49, 22.4), true);
  assert.equal(insideMain(67.04, 48, 22.4), false);
  assert.match(formatOvalReachCompact(tromso!), /diffus ab ca\. 20 nT/);
  assert.match(formatOvalReachCompact(tromso!), /Hauptoval ab ca\. 50 nT/);
  assert.match(formatOvalReachLong(tromso!), /diffuses Licht ab ca/);

  // Quiet AL: a site at 70° geomagnetic latitude at midnight is already inside the main oval
  // and the diffuse zone even at 18 nT.
  const quietMain = computeOvalReach({ lat: 69.65, gmLat: 70, mlt: 0 });
  assert.ok(quietMain);
  assert.equal(quietMain!.diffuse.state, "at_min");
  assert.equal(quietMain!.diffuse.alNt, 18);
  assert.equal(quietMain!.main.state, "at_min");
  assert.equal(quietMain!.main.alNt, 18);
  assert.equal(insideMain(70, 18, 0), true);
  assert.equal(insideDiffuse(70, 18, 0), true);
  assert.match(formatOvalReachCompact(quietMain!), /diffus schon bei 18 nT/);
  assert.match(formatOvalReachCompact(quietMain!), /Hauptoval schon bei 18 nT/);
  assert.match(formatOvalReachLong(quietMain!), /schon bei ruhiger Lage/);
  assert.match(formatOvalReachLong(quietMain!), /18 nT/);

  // Munich-like latitude: neither region is reached within the 650 nT model limit.
  const munich = computeOvalReach({ lat: 48.14, gmLat: 43.19, mlt: 22.4 });
  assert.ok(munich);
  assert.equal(munich!.diffuse.state, "beyond");
  assert.equal(munich!.diffuse.alNt, null);
  assert.equal(munich!.main.state, "beyond");
  assert.equal(munich!.main.alNt, null);
  assert.equal(insideDiffuse(43.19, STARKOV_AL_MAX, 22.4), false);
  assert.match(formatOvalReachCompact(munich!), /diffus nicht bis 650 nT/);
  assert.match(formatOvalReachCompact(munich!), /Hauptoval nicht bis 650 nT/);
  assert.match(formatOvalReachLong(munich!), /Weder diffuses Licht noch Hauptoval/);
  assert.match(formatOvalReachLong(munich!), /650 nT \|AL\| \(Modellgrenze\) erreicht/);

  // Poleward sites are checked against the poleward edge too (Longyearbyen at midnight MLT):
  // the site stays poleward of the oval even at 650 nT, so no threshold is claimed.
  const svalbard = computeOvalReach({ lat: 78.22, gmLat: 75.2, mlt: 22.4 });
  assert.ok(svalbard);
  assert.equal(svalbard!.diffuse.state, "beyond");
  assert.equal(svalbard!.main.state, "beyond");
  assert.equal(insideMain(75.2, STARKOV_AL_MAX, 22.4), false);
  assert.equal(insideDiffuse(75.2, STARKOV_AL_MAX, 22.4), false);

  // MLT is normalised to 0..24; the result is independent of +24 h / negative wrap.
  const wrapped = computeOvalReach({ lat: 64.15, gmLat: 64.2, mlt: 46.4 });
  assert.deepEqual(wrapped, reykjavik);
  assert.deepEqual(computeOvalReach({ lat: 64.15, gmLat: 64.2, mlt: -1.6 }), reykjavik);

  // Southern hemisphere and invalid inputs have no statement.
  assert.equal(computeOvalReach({ lat: -45, gmLat: -48, mlt: 22.4 }), null);
  assert.equal(computeOvalReach({ lat: 60, gmLat: -10, mlt: 22.4 }), null);
  assert.equal(computeOvalReach({ lat: 95, gmLat: 60, mlt: 22.4 }), null);
  assert.equal(computeOvalReach({ lat: 60, gmLat: Number.NaN, mlt: 22.4 }), null);
  assert.equal(computeOvalReach({ lat: 60, gmLat: 60, mlt: Number.NaN }), null);
});
