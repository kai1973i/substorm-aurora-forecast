import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ASTRONOMICAL_DARK_SUN_ALT_DEG,
  computeLocalSky,
  geomagneticPoleBearingDeg,
  moonInfo,
  moonPhaseName,
  solarAltitudeDeg,
} from "../src/lib/local-sky.ts";
import { CGM_POLE_LAT_DEG, CGM_POLE_LON_DEG } from "../src/lib/cgm.ts";
import {
  compassPoint,
  computeOvalView,
  directionWord,
  ovalElevationDeg,
} from "../src/lib/oval-view.ts";
import {
  PLACES_MAX,
  PLACES_STORAGE_KEY,
  addPlace,
  createPlacesState,
  markCustomLocation,
  parsePlacesState,
  removePlace,
  selectPlace,
  serializePlacesState,
  type PlacesState,
} from "../src/lib/places.ts";
import {
  NIGHT_WINDOW_MAX_COUNT,
  computeNightWindows,
  type HourlyWeatherPoint,
} from "../src/lib/night-windows.ts";
import {
  advanceObserverAlert,
  createObserverAlertState,
  observerAlertPhase,
  setObserverAlertArmed,
} from "../src/lib/observer-alert.ts";
import { cloudStateFromWeather } from "../src/lib/outdoor-status.ts";
import {
  EXPOSURE_BRIGHT_MOON_ILLUMINATION,
  SENSOR_FORMATS,
  computeAuroraExposure,
  formatIsoStart,
  formatShutterSeconds,
  getSensorFormat,
} from "../src/lib/aurora-exposure.ts";
import {
  BZ_PREWARNING_BZ_CLEAR_NT,
  BZ_PREWARNING_BZ_SOUTH_NT,
  BZ_PREWARNING_MAX_DATA_AGE_MINUTES,
  BZ_PREWARNING_SPEED_CLEAR_KM_S,
  BZ_PREWARNING_SPEED_KM_S,
  advanceBzPreWarning,
  bzPreWarningPhase,
  createBzPreWarningState,
  formatBzPreWarningReason,
  setBzPreWarningArmed,
  type BzPreWarningSample,
} from "../src/lib/bz-prewarning.ts";

const HOUR = 3_600_000;

function makeHourly(
  startMs: number,
  hours: number,
  fn: (index: number) => Partial<HourlyWeatherPoint> = () => ({}),
): HourlyWeatherPoint[] {
  const out: HourlyWeatherPoint[] = [];
  for (let i = 0; i < hours; i++) {
    out.push({
      timeMs: startMs + i * HOUR,
      cloudPct: 10,
      precipMm: 0,
      precipProbPct: 5,
      apparentTempC: -8,
      windKmh: 10,
      ...fn(i),
    });
  }
  return out;
}

test("moon phase and illumination match known new, quarter and full moons", () => {
  const newMoon = moonInfo(60.17, 24.94, Date.parse("2024-04-08T18:00:00Z"));
  assert.ok(newMoon);
  assert.equal(newMoon!.phaseName, "Neumond");
  assert.ok(newMoon!.illumination < 0.01, `illumination ${newMoon!.illumination}`);
  assert.ok(
    newMoon!.elongationDeg < 5 || newMoon!.elongationDeg > 355,
    `elongation ${newMoon!.elongationDeg}`,
  );
  assert.ok(newMoon!.altitudeDeg < 0, "new moon near the sun is below the horizon in Helsinki");

  const firstQuarter = moonInfo(60.17, 24.94, Date.parse("2024-04-15T19:00:00Z"));
  assert.ok(firstQuarter);
  assert.equal(firstQuarter!.phaseName, "zunehmender Halbmond");
  assert.equal(firstQuarter!.waxing, true);
  assert.ok(firstQuarter!.illumination > 0.45 && firstQuarter!.illumination < 0.55);

  const fullMoon = moonInfo(60.17, 24.94, Date.parse("2024-09-18T02:44:00Z"));
  assert.ok(fullMoon);
  assert.equal(fullMoon!.phaseName, "Vollmond");
  assert.equal(fullMoon!.waxing, false);
  assert.ok(fullMoon!.illumination > 0.99);

  // December full moon: up in the Helsinki night sky while the sun is far below the horizon.
  const decemberFull = Date.parse("2026-12-24T22:00:00Z");
  const decMoon = moonInfo(60.17, 24.94, decemberFull);
  assert.ok(decMoon);
  assert.equal(decMoon!.phaseName, "Vollmond");
  assert.ok(decMoon!.altitudeDeg > 20, `moon altitude ${decMoon!.altitudeDeg}`);
  assert.ok(solarAltitudeDeg(60.17, 24.94, decemberFull) < ASTRONOMICAL_DARK_SUN_ALT_DEG);
  assert.ok(decMoon!.altitudeDeg >= -90 && decMoon!.altitudeDeg <= 90);

  assert.equal(moonPhaseName(0), "Neumond");
  assert.equal(moonPhaseName(45), "zunehmende Sichel");
  assert.equal(moonPhaseName(90), "zunehmender Halbmond");
  assert.equal(moonPhaseName(135), "zunehmender Mond");
  assert.equal(moonPhaseName(180), "Vollmond");
  assert.equal(moonPhaseName(225), "abnehmender Mond");
  assert.equal(moonPhaseName(270), "abnehmender Halbmond");
  assert.equal(moonPhaseName(315), "abnehmende Sichel");
  assert.equal(moonPhaseName(350), "Neumond");

  assert.equal(moonInfo(95, 24.94, decemberFull), null);
  assert.equal(moonInfo(60.17, 24.94, Number.NaN), null);
});

test("oval viewing guide gives bearing, compass point, elevation and honest limits", () => {
  assert.equal(compassPoint(0), "N");
  assert.equal(compassPoint(90), "O");
  assert.equal(compassPoint(225), "SW");
  assert.equal(compassPoint(342.8), "NNW");
  assert.equal(compassPoint(-10), "N");
  assert.equal(directionWord(342.8), "Norden");
  assert.equal(directionWord(90), "Osten");
  assert.equal(directionWord(225), "Südwesten");

  const zero = ovalElevationDeg(0);
  const five = ovalElevationDeg(5);
  const ten = ovalElevationDeg(10);
  const twenty = ovalElevationDeg(20);
  assert.ok(zero !== null && zero > 89 && zero <= 90);
  assert.ok(five !== null && ten !== null && twenty !== null);
  assert.ok(five! > ten! && ten! > 0, "elevation decreases with angular distance");
  assert.ok(twenty! < 0, "120 km oval is below the horizon at 20 degrees distance");
  assert.equal(ovalElevationDeg(Number.NaN), null);

  const bearing = geomagneticPoleBearingDeg(60.17, 24.94);
  assert.ok(bearing !== null && bearing > 330 && bearing < 355);
  assert.equal(geomagneticPoleBearingDeg(95, 0), null);

  const oval = {
    sectors: [0, 6, 12, 18].map((mlt, i) => ({
      mlt,
      polewardLat: 70 + i,
      equatorwardLat: 60 + i,
      diffuseLat: 55 + i,
    })),
  };
  const winter = Date.UTC(2025, 11, 21, 22, 0, 0);
  const helsinki = computeLocalSky(60.17, 24.94, winter, oval);
  assert.ok(helsinki && helsinki.polewardBoundary !== null);
  const view = computeOvalView({
    lat: 60.17,
    lon: 24.94,
    gmLat: helsinki!.gmLat,
    mainBoundary: helsinki!.mainBoundary,
    polewardBoundary: helsinki!.polewardBoundary,
  });
  assert.equal(view.relation, "equatorward");
  assert.match(view.headline, /^Blick nach Norden \(\d+°\), etwa \d+° über dem Horizont\.$/);
  assert.equal(view.compassPoint, "N");
  assert.ok(view.elevationDeg !== null && view.elevationDeg > 0 && view.elevationDeg < 60);
  assert.match(view.detail, /Näherung/);
  assert.match(view.detail, /120 km/);
  assert.match(view.detail, /Keine Sichtvorhersage/);

  // Without poleward boundary the older oval input still works (poleward boundary null).
  const legacy = computeLocalSky(60.17, 24.94, winter, {
    sectors: [
      { mlt: 0, equatorwardLat: 60, diffuseLat: 55 },
      { mlt: 6, equatorwardLat: 62, diffuseLat: 57 },
      { mlt: 12, equatorwardLat: 64, diffuseLat: 59 },
      { mlt: 18, equatorwardLat: 62, diffuseLat: 57 },
    ],
  });
  assert.equal(legacy!.polewardBoundary, null);

  const inside = computeOvalView({
    lat: 69.65,
    lon: 18.96,
    gmLat: 65,
    mainBoundary: 60,
    polewardBoundary: 70,
  });
  assert.equal(inside.relation, "inside");
  assert.equal(inside.elevationDeg, null);
  assert.match(inside.headline, /über den Kopf/);

  // North of the oval: look equatorward, opposite the pole bearing.
  const pole78 = geomagneticPoleBearingDeg(78, 15, CGM_POLE_LAT_DEG, CGM_POLE_LON_DEG)!;
  const poleward = computeOvalView({
    lat: 78,
    lon: 15,
    gmLat: 75,
    mainBoundary: 60,
    polewardBoundary: 68,
  });
  assert.equal(poleward.relation, "poleward");
  assert.equal(poleward.targetBearingDeg, Math.round((pole78 + 180) % 360));
  assert.ok(poleward.elevationDeg !== null && poleward.elevationDeg > 0);

  const south = computeOvalView({
    lat: -40,
    lon: 175,
    gmLat: -45,
    mainBoundary: 60,
    polewardBoundary: 70,
  });
  assert.equal(south.relation, "unavailable");
  assert.equal(south.targetBearingDeg, null);
  assert.match(south.headline, /Südhalbkugel/);

  const noOval = computeOvalView({
    lat: 60.17,
    lon: 24.94,
    gmLat: 58,
    mainBoundary: null,
  });
  assert.equal(noOval.relation, "unavailable");
  assert.match(noOval.headline, /Keine Richtungsangabe/);

  const invalid = computeOvalView({
    lat: 60.17,
    lon: 24.94,
    gmLat: Number.NaN,
    mainBoundary: 60,
  });
  assert.equal(invalid.relation, "unavailable");
});

test("saved places: validation, limit, selection, removal and local parsing", () => {
  assert.equal(PLACES_MAX, 5);
  assert.equal(PLACES_STORAGE_KEY, "substorm-places-v1");
  const empty = createPlacesState();
  assert.deepEqual(empty, { places: [], activeId: null, lat: 60.17, lon: 24.94 });

  let state: PlacesState = empty;
  const add = (id: string, name: string, lat: number, lon: number) => {
    const result = addPlace(state, { id, name, lat, lon });
    if (!result.error) state = result.state;
    return result.error;
  };

  assert.match(add("a", "   ", 60, 20) ?? "", /Namen/);
  assert.match(add("a", "Tromsø", Number.NaN, 20) ?? "", /Koordinaten/);
  assert.equal(add("a", "  Tromsø  ", 69.64921, 18.95532), null);
  assert.equal(state.places.length, 1);
  assert.equal(state.activeId, "a");
  assert.equal(state.places[0].name, "Tromsø");
  assert.equal(state.places[0].lat, 69.6492);
  assert.equal(state.lon, 18.9553);

  // Duplicate name (case-insensitive) and duplicate coordinates are rejected.
  assert.match(add("b", "tromsø", 70, 20) ?? "", /Name/);
  assert.match(add("b", "Zweiter Ort", 69.6492, 18.9553) ?? "", /schon gespeichert/);
  assert.match(add("", "Ohne ID", 60.5, 25) ?? "", /konnte nicht gespeichert/);
  assert.match(add("a", "Neue ID", 60.5, 25) ?? "", /konnte nicht gespeichert/);

  assert.equal(add("b", "Abisko", 68.35, 18.83), null);
  assert.equal(add("c", "Kilpisjärvi", 69.05, 20.8), null);
  assert.equal(add("d", "Rovaniemi", 66.5, 25.7), null);
  assert.equal(add("e", "Sodankylä", 67.42, 26.6), null);
  assert.equal(state.places.length, 5);
  assert.match(add("f", "Sechster Ort", 62, 25) ?? "", /Höchstens 5/);
  assert.equal(state.activeId, "e");

  // Select another saved place and keep saved order.
  const selected = selectPlace(state, "b");
  assert.equal(selected.activeId, "b");
  assert.equal(selected.lat, 68.35);
  assert.equal(selected.lon, 18.83);
  assert.equal(selectPlace(selected, "missing"), selected);

  // Removing a non-active place keeps selection; removing the active place clears it
  // but keeps the current coordinates.
  const removedOther = removePlace(selected, "a");
  assert.equal(removedOther.places.length, 4);
  assert.equal(removedOther.activeId, "b");
  const removedActive = removePlace(selected, "b");
  assert.equal(removedActive.activeId, null);
  assert.equal(removedActive.lat, 68.35);
  assert.equal(removedActive.lon, 18.83);

  const custom = markCustomLocation(selected, 65.5, 22.5);
  assert.equal(custom.activeId, null);
  assert.equal(custom.lat, 65.5);
  assert.equal(selectPlace(custom, "c").activeId, "c");
  assert.equal(markCustomLocation(selected, Number.NaN, 22.5).activeId, null);

  // Roundtrip and active-place consistency.
  const json = serializePlacesState(selected);
  const parsed = parsePlacesState(json);
  assert.deepEqual(parsed, selected);
  assert.equal(parsed.places.length, 5);
  const jsonCustom = serializePlacesState(custom);
  assert.deepEqual(parsePlacesState(jsonCustom), custom);
  // If activeId is set, the active place coordinates win over stale stored coordinates.
  const tampered = JSON.parse(json) as Record<string, unknown>;
  tampered.lat = 10;
  tampered.lon = 10;
  assert.equal(parsePlacesState(JSON.stringify(tampered)).lat, 68.35);

  // Corrupt storage falls back safely and drops invalid entries / extra places.
  assert.deepEqual(parsePlacesState(null), empty);
  assert.deepEqual(parsePlacesState(""), empty);
  assert.deepEqual(parsePlacesState("{bad"), empty);
  assert.deepEqual(parsePlacesState("[]"), empty);
  assert.deepEqual(parsePlacesState("null"), empty);
  const badEntries = parsePlacesState(
    JSON.stringify({
      places: [
        { id: "ok", name: "Gültig", lat: 65, lon: 20 },
        { id: "bad-coord", name: "Schlecht", lat: 200, lon: 20 },
        { id: "ok", name: "Doppelte ID", lat: 66, lon: 21 },
        { id: "no-name", name: "", lat: 67, lon: 22 },
        "nonsense",
      ],
      activeId: "missing",
      lat: 64,
      lon: 21,
    }),
  );
  assert.equal(badEntries.places.length, 1);
  assert.equal(badEntries.activeId, null);
  assert.equal(badEntries.lat, 64);
  assert.equal(parsePlacesState("{}").places.length, 0);
  const tooMany = parsePlacesState(
    JSON.stringify({
      places: Array.from({ length: 8 }, (_, i) => ({
        id: `p${i}`,
        name: `Ort ${i}`,
        lat: 60 + i,
        lon: 20,
      })),
    }),
  );
  assert.equal(tooMany.places.length, PLACES_MAX);
});

test("night windows: clear, dry, astronomically dark stretches, with gaps and limits", () => {
  const start = Date.UTC(2025, 11, 21, 16, 0, 0);
  const now = start + 1.5 * HOUR;
  const hourly = makeHourly(start, 48, (i) => {
    const item: Partial<HourlyWeatherPoint> = {
      cloudPct: 90,
      precipMm: 0,
      precipProbPct: 10,
      apparentTempC: -8 - i * 0.1,
      windKmh: 10,
    };
    if ([2, 3, 4, 5].includes(i)) {
      item.cloudPct = 10;
      item.precipProbPct = 5;
    }
    if (i === 3) item.cloudPct = 35;
    if (i === 4) item.precipMm = 0.2;
    if ([9, 10].includes(i)) {
      item.cloudPct = 0;
      item.precipProbPct = 10;
    }
    if (i === 10) item.cloudPct = null; // missing cloud breaks the window
    return item;
  });

  const result = computeNightWindows({ lat: 60.17, lon: 24.94, nowMs: now, hourly });
  assert.ok(result);
  assert.equal(result!.hasHourlyData, true);
  assert.equal(result!.twilight.darkNow, true);
  assert.equal(result!.twilight.state, "normal");
  assert.ok(result!.twilight.nextDawnMs !== null);
  assert.ok(result!.twilight.nextDuskMs !== null);
  assert.ok(result!.twilight.nextDawnMs! > now);
  assert.ok(result!.twilight.nextDuskMs! > result!.twilight.nextDawnMs!);
  assert.ok(result!.twilight.nextDawnMs! < now + 48 * HOUR);

  // Hourly boundary rules: dark hours only, cloud <= 50 %, rain <= 0.1 mm,
  // rain probability <= 50 %, missing values never count as clear.
  assert.deepEqual(
    {
      darkHours: result!.darkHours,
      clearDarkHours: result!.clearDarkHours,
      cloudyDarkHours: result!.cloudyDarkHours,
      rainDarkHours: result!.rainDarkHours,
      missingDarkHours: result!.missingDarkHours,
    },
    { darkHours: 25, clearDarkHours: 4, cloudyDarkHours: 19, rainDarkHours: 1, missingDarkHours: 1 },
  );

  assert.equal(result!.totalWindows, 3);
  assert.equal(result!.windows.length, Math.min(3, NIGHT_WINDOW_MAX_COUNT));
  const [first, second, third] = result!.windows;
  assert.equal(first.startMs, start + 2 * HOUR);
  assert.equal(first.endMs, start + 4 * HOUR);
  assert.equal(first.hours, 2);
  assert.equal(first.startsNow, false);
  assert.equal(first.minCloudPct, 10);
  assert.equal(first.maxCloudPct, 35);
  assert.equal(first.meanCloudPct, 23);
  assert.equal(first.maxPrecipMm, 0);
  assert.equal(first.maxPrecipProbPct, 5);
  assert.equal(first.maxWindKmh, 10);
  assert.ok(first.minApparentTempC !== null && Math.abs(first.minApparentTempC - -8.3) < 1e-9);
  assert.ok(first.maxApparentTempC !== null && Math.abs(first.maxApparentTempC - -8.2) < 1e-9);
  assert.ok(first.moonIllumination !== null && first.moonIllumination < 0.1);
  assert.equal(first.moonStirs, false);

  assert.equal(second.startMs, start + 5 * HOUR);
  assert.equal(second.endMs, start + 6 * HOUR);
  assert.equal(second.hours, 1);
  assert.equal(third.startMs, start + 9 * HOUR);
  assert.equal(third.endMs, start + 10 * HOUR);
  assert.equal(third.hours, 1);

  // Exact threshold values are allowed; one step beyond blocks the hour.
  const edgeStart = Date.UTC(2025, 11, 21, 19, 0, 0);
  const edge = computeNightWindows({
    lat: 60.17,
    lon: 24.94,
    nowMs: edgeStart,
    hourly: makeHourly(edgeStart, 3, (i) => ({
      cloudPct: i === 0 ? 50 : 51,
      precipMm: i === 0 ? 0.1 : 0.11,
      precipProbPct: i === 0 ? 50 : 51,
    })),
  });
  assert.ok(edge);
  assert.equal(edge!.totalWindows, 1);
  assert.equal(edge!.windows[0].hours, 1);
  assert.equal(edge!.clearDarkHours, 1);

  // Missing weather inputs: cloud alone is not enough; precipitation/probability
  // may be missing individually only if the other is known and dry.
  const missingStart = edgeStart;
  const missing = computeNightWindows({
    lat: 60.17,
    lon: 24.94,
    nowMs: missingStart,
    hourly: makeHourly(missingStart, 4, (i) => {
      if (i === 0) return { cloudPct: 10, precipMm: null, precipProbPct: 10 };
      if (i === 1) return { cloudPct: 10, precipMm: 0, precipProbPct: null };
      if (i === 2) return { cloudPct: 10, precipMm: null, precipProbPct: null };
      return { cloudPct: null, precipMm: 0, precipProbPct: 0 };
    }),
  });
  assert.ok(missing);
  assert.equal(missing!.missingDarkHours, 2);
  // Slots 0 and 1 are consecutive good hours -> one 2 h window.
  assert.equal(missing!.totalWindows, 1);
  assert.equal(missing!.windows[0].hours, 2);

  // Running window is clipped to "now" and reported with startsNow.
  const clipped = computeNightWindows({
    lat: 60.17,
    lon: 24.94,
    nowMs: start + 2.5 * HOUR,
    hourly: makeHourly(start, 8, (i) => ({ cloudPct: i >= 2 && i <= 3 ? 10 : 90 })),
  });
  assert.ok(clipped);
  assert.equal(clipped!.windows[0].startsNow, true);
  assert.equal(clipped!.windows[0].startMs, start + 2.5 * HOUR);
  assert.equal(clipped!.windows[0].endMs, start + 4 * HOUR);
  assert.equal(clipped!.windows[0].hours, 1.5);

  // Missing hourly data: explicit "no data" instead of an empty clear forecast.
  const noData = computeNightWindows({ lat: 60.17, lon: 24.94, nowMs: now, hourly: [] });
  assert.ok(noData);
  assert.equal(noData!.hasHourlyData, false);
  assert.equal(noData!.windows.length, 0);
  assert.equal(noData!.darkHours, 0);

  // Polar summer: sun stays above -18° -> no dark windows.
  const summer = Date.UTC(2026, 5, 21, 12, 0, 0);
  const polarDay = computeNightWindows({
    lat: 80,
    lon: 15,
    nowMs: summer,
    hourly: makeHourly(summer, 48),
  });
  assert.ok(polarDay);
  assert.equal(polarDay!.twilight.state, "never_dark");
  assert.equal(polarDay!.darkHours, 0);
  assert.equal(polarDay!.totalWindows, 0);
  assert.ok(polarDay!.twilight.nextDuskMs === null);
  assert.ok(polarDay!.twilight.nextDawnMs === null);
  assert.equal(polarDay!.hasHourlyData, true);

  // Polar night (far north at winter solstice): sun stays below -18° all 48 h.
  const winterStart = Date.UTC(2025, 11, 21, 12, 0, 0);
  const polarNight = computeNightWindows({
    lat: 87,
    lon: 15,
    nowMs: winterStart,
    hourly: makeHourly(winterStart, 48),
  });
  assert.ok(polarNight);
  assert.equal(polarNight!.twilight.state, "always_dark");
  assert.equal(polarNight!.totalWindows, 1);
  assert.equal(polarNight!.windows[0].startsNow, true);
  assert.equal(polarNight!.windows[0].hours, 48);

  assert.equal(computeNightWindows({ lat: 95, lon: 15, nowMs: now, hourly }), null);
  assert.equal(computeNightWindows({ lat: 60, lon: 15, nowMs: Number.NaN, hourly }), null);
});

test("local observation alert fires once per episode and only for 'observe'", () => {
  let state = createObserverAlertState();
  assert.equal(observerAlertPhase(state), "off");

  // Not armed: nothing fires, even for observe.
  let step = advanceObserverAlert(state, "observe", 1000);
  assert.equal(step.trigger, false);
  assert.equal(step.state.alertedForEpisode, false);

  state = setObserverAlertArmed(state, true);
  assert.equal(observerAlertPhase(state), "armed");

  // Non-observe verdicts never fire.
  for (const verdict of ["standby", "no_window", "unknown", null] as const) {
    step = advanceObserverAlert(state, verdict, 1000);
    assert.equal(step.trigger, false, `verdict ${verdict}`);
    assert.equal(step.state.armed, true);
  }

  // Hidden tab: does not fire and does not mark the episode.
  step = advanceObserverAlert(state, "observe", 2000, false);
  assert.equal(step.trigger, false);
  state = step.state;

  // Visible with observe: fires once with the timestamp.
  step = advanceObserverAlert(state, "observe", 3000, true);
  assert.equal(step.trigger, true);
  assert.equal(step.state.lastTriggeredAtMs, 3000);
  state = step.state;
  assert.equal(observerAlertPhase(state), "triggered");

  // Staying in observe does not nag again.
  step = advanceObserverAlert(state, "observe", 4000, true);
  assert.equal(step.trigger, false);
  assert.equal(step.state.lastTriggeredAtMs, 3000);

  // Leaving observe re-arms the episode; re-entering fires again.
  step = advanceObserverAlert(state, "standby", 5000, true);
  assert.equal(step.trigger, false);
  assert.equal(step.state.alertedForEpisode, false);
  assert.equal(observerAlertPhase(step.state), "armed");
  state = step.state;
  step = advanceObserverAlert(state, "observe", 6000, true);
  assert.equal(step.trigger, true);
  assert.equal(step.state.lastTriggeredAtMs, 6000);

  // Disarming resets everything and stops further triggers.
  state = setObserverAlertArmed(step.state, false);
  assert.deepEqual(state, createObserverAlertState());
  step = advanceObserverAlert(state, "observe", 7000, true);
  assert.equal(step.trigger, false);

  // Invalid timestamps never trigger.
  state = setObserverAlertArmed(state, true);
  step = advanceObserverAlert(state, "observe", Number.NaN, true);
  assert.equal(step.trigger, false);
});

test("cloud state helper mirrors quick-status cloud states", () => {
  const base = { valid: true, cloud: null, cloudError: null, cloudLoading: false };
  assert.equal(cloudStateFromWeather({ ...base, cloud: 20 }), "ok");
  assert.equal(cloudStateFromWeather({ ...base, cloudLoading: true }), "loading");
  assert.equal(cloudStateFromWeather({ ...base, cloudError: "HTTP 500" }), "error");
  assert.equal(cloudStateFromWeather({ ...base }), "error");
  assert.equal(
    cloudStateFromWeather({ ...base, valid: false, cloud: 20, cloudLoading: true }),
    "no-location",
  );
});

test("aurora exposure calculator computes NPF and 500 rule and classifies twilight and moon", () => {
  assert.equal(SENSOR_FORMATS.length, 5);
  assert.equal(getSensorFormat("full-frame")!.crop, 1);
  assert.equal(getSensorFormat("mft")!.crop, 2);
  assert.equal(getSensorFormat("nope"), null);
  assert.equal(EXPOSURE_BRIGHT_MOON_ILLUMINATION, 0.4);

  const base = {
    focalLengthMm: 14,
    sensorId: "full-frame" as const,
    megapixels: 24,
    aperture: 2.8,
    sunAltDeg: -25,
    moon: { altitudeDeg: -20, illumination: 0.1 },
  };

  // Full frame 24 MP, 14 mm, f/2.8: pixel pitch 6 µm, NPF (98 + 180) / 14 = 19.9 s,
  // 500 rule 500 / 14 = 35.7 s; NPF is the cautious start value.
  const ff = computeAuroraExposure(base);
  assert.ok(ff);
  assert.ok(Math.abs(ff!.pixelPitchUm - 6) < 0.05);
  assert.ok(Math.abs(ff!.npfSeconds - 19.9) < 0.06);
  assert.ok(Math.abs(ff!.rule500Seconds - 35.7) < 0.06);
  assert.equal(ff!.guideRule, "npf");
  assert.equal(ff!.guideSeconds, ff!.npfSeconds);
  assert.ok(Math.abs(ff!.equivalentFocalMm - 14) < 1e-9);
  assert.equal(ff!.lightKind, "dark");
  assert.equal(ff!.lightTitle, "Astronomisch dunkel");
  assert.equal(ff!.isoLow, 1600);
  assert.equal(ff!.isoHigh, 3200);
  assert.match(ff!.lightDetail, /Mond steht unter dem Horizont/);
  assert.match(ff!.apertureText, /typischer Startwert/);

  // APS-C (crop 1.5), 18 mm, f/3.5: pixel pitch 3.9 µm, NPF 13.3 s, 500 rule 18.5 s.
  const apsc = computeAuroraExposure({
    ...base,
    focalLengthMm: 18,
    sensorId: "aps-c",
    aperture: 3.5,
  });
  assert.ok(apsc);
  assert.ok(Math.abs(apsc!.pixelPitchUm - 3.9) < 0.05);
  assert.ok(Math.abs(apsc!.npfSeconds - 13.3) < 0.06);
  assert.ok(Math.abs(apsc!.rule500Seconds - 18.5) < 0.06);
  assert.equal(apsc!.equivalentFocalMm, 27);
  assert.equal(apsc!.guideRule, "npf");
  assert.match(apsc!.apertureText, /schon abgeblendet/);

  // Smartphone preset (crop 3.5, 12 MP, 6.9 mm, f/1.8): NPF 19.7 s, 500 rule 20.7 s.
  const phone = computeAuroraExposure({
    ...base,
    focalLengthMm: 6.9,
    sensorId: "smartphone",
    megapixels: 12,
    aperture: 1.8,
  });
  assert.ok(phone);
  assert.ok(Math.abs(phone!.npfSeconds - 19.7) < 0.06);
  assert.ok(Math.abs(phone!.rule500Seconds - 20.7) < 0.06);
  assert.ok(Math.abs(phone!.equivalentFocalMm - 24.2) < 0.06);
  assert.equal(phone!.guideRule, "npf");
  assert.match(phone!.apertureText, /sehr lichtstark/);

  // Strongly stopped-down aperture: the 500 rule is stricter than NPF.
  const stopped = computeAuroraExposure({
    ...base,
    sensorId: "mft",
    megapixels: 20,
    focalLengthMm: 14,
    aperture: 22,
    sunAltDeg: null,
    moon: null,
  });
  assert.ok(stopped);
  assert.equal(stopped!.guideRule, "rule500");
  assert.equal(stopped!.guideSeconds, stopped!.rule500Seconds);
  assert.ok(stopped!.npfSeconds > stopped!.rule500Seconds);
  assert.match(stopped!.apertureText, /stark abgeblendet/);
  assert.equal(stopped!.lightKind, "unknown");
  assert.equal(stopped!.isoLow, 1600);
  assert.equal(stopped!.isoHigh, 3200);
  assert.match(stopped!.lightDetail, /Ohne gültigen Standort/);

  // Moon above the horizon and >= 40 % illuminated: bright moon, lower ISO start.
  const brightMoon = computeAuroraExposure({
    ...base,
    moon: { altitudeDeg: 35, illumination: 0.9 },
  });
  assert.ok(brightMoon);
  assert.equal(brightMoon!.lightKind, "dark");
  assert.equal(brightMoon!.isoLow, 400);
  assert.equal(brightMoon!.isoHigh, 800);
  assert.match(brightMoon!.lightDetail, /Mond steht hell über dem Horizont \(90 %, 35° hoch\)/);

  // Weak moon above the horizon stays in the dark-sky ISO range.
  const dimMoon = computeAuroraExposure({
    ...base,
    moon: { altitudeDeg: 20, illumination: 0.25 },
  });
  assert.ok(dimMoon);
  assert.equal(dimMoon!.lightKind, "dark");
  assert.equal(dimMoon!.isoLow, 1600);
  assert.match(dimMoon!.lightDetail, /nur schwach am Himmel/);
  // Moon exactly on the horizon counts as not above it.
  const horizonMoon = computeAuroraExposure({
    ...base,
    moon: { altitudeDeg: 0, illumination: 1 },
  });
  assert.equal(horizonMoon!.isoLow, 1600);
  assert.match(horizonMoon!.lightDetail, /unter dem Horizont/);

  // Twilight with a bright moon adds the moon note; ISO starts lower than dark sky.
  const twilight = computeAuroraExposure({
    ...base,
    sunAltDeg: -10,
    moon: { altitudeDeg: 30, illumination: 0.8 },
  });
  assert.ok(twilight);
  assert.equal(twilight!.lightKind, "twilight");
  assert.equal(twilight!.lightTitle, "Dämmerung");
  assert.equal(twilight!.isoLow, 800);
  assert.equal(twilight!.isoHigh, 1600);
  assert.match(twilight!.lightDetail, /Sonne steht zwischen −6° und −18°/);
  assert.match(twilight!.lightDetail, /zusätzlich hell/);

  // Sun boundaries: -6 is still too bright, below -18 is astronomical darkness.
  const tooBright = computeAuroraExposure({ ...base, sunAltDeg: -2 });
  assert.ok(tooBright);
  assert.equal(tooBright!.lightKind, "too_bright");
  assert.equal(tooBright!.isoLow, null);
  assert.equal(tooBright!.isoHigh, null);
  assert.equal(formatIsoStart(tooBright!.isoLow, tooBright!.isoHigh), "–");
  assert.equal(computeAuroraExposure({ ...base, sunAltDeg: -6 })!.lightKind, "too_bright");
  assert.equal(computeAuroraExposure({ ...base, sunAltDeg: -6.01 })!.lightKind, "twilight");
  assert.equal(computeAuroraExposure({ ...base, sunAltDeg: -18 })!.lightKind, "twilight");
  assert.equal(computeAuroraExposure({ ...base, sunAltDeg: -18.01 })!.lightKind, "dark");

  // Invalid inputs return null instead of inventing a recommendation.
  assert.equal(computeAuroraExposure({ ...base, focalLengthMm: 0 }), null);
  assert.equal(computeAuroraExposure({ ...base, focalLengthMm: Number.NaN }), null);
  assert.equal(computeAuroraExposure({ ...base, aperture: 0.5 }), null);
  assert.equal(computeAuroraExposure({ ...base, aperture: 40 }), null);
  assert.equal(computeAuroraExposure({ ...base, megapixels: 0 }), null);
  assert.equal(
    computeAuroraExposure({ ...base, sensorId: "nope" as unknown as "full-frame" }),
    null,
  );
  assert.equal(computeAuroraExposure({ ...base, sunAltDeg: Number.NaN }), null);
  assert.equal(
    computeAuroraExposure({ ...base, moon: { altitudeDeg: 20, illumination: 1.5 } }),
    null,
  );
  assert.equal(
    computeAuroraExposure({ ...base, moon: { altitudeDeg: 95, illumination: 0.5 } }),
    null,
  );

  assert.equal(formatShutterSeconds(19.9), "20 s");
  assert.equal(formatShutterSeconds(35.7), "36 s");
  assert.equal(formatShutterSeconds(6.44), "6,4 s");
  assert.equal(formatShutterSeconds(0.31), "0,31 s");
  assert.equal(formatShutterSeconds(Number.NaN), "–");
  assert.equal(formatIsoStart(1600, 3200), "ISO 1600–3200");
  assert.equal(formatIsoStart(800, 800), "ISO 800");
});

test("Bz pre-warning fires once per episode with hysteresis and fresh data only", () => {
  assert.equal(BZ_PREWARNING_BZ_SOUTH_NT, -8);
  assert.equal(BZ_PREWARNING_BZ_CLEAR_NT, -5);
  assert.equal(BZ_PREWARNING_SPEED_KM_S, 550);
  assert.equal(BZ_PREWARNING_SPEED_CLEAR_KM_S, 500);
  assert.equal(BZ_PREWARNING_MAX_DATA_AGE_MINUTES, 15);

  const T0 = Date.UTC(2026, 11, 25, 22, 0, 0);
  const sample = (overrides: Partial<BzPreWarningSample> = {}): BzPreWarningSample => ({
    observedAtMs: T0,
    bzGsm: 0,
    speedKmS: 400,
    ...overrides,
  });

  let state = createBzPreWarningState();
  assert.equal(bzPreWarningPhase(state), "off");

  // Not armed: no trigger, no state change.
  let step = advanceBzPreWarning(state, sample({ bzGsm: -15 }), T0 + 60_000);
  assert.equal(step.trigger, false);
  assert.equal(step.state, state);

  state = setBzPreWarningArmed(state, true);
  assert.equal(bzPreWarningPhase(state), "armed");
  assert.equal(setBzPreWarningArmed(state, true), state);

  // Calm conditions never trigger.
  step = advanceBzPreWarning(state, sample(), T0 + 60_000, true);
  assert.equal(step.trigger, false);
  assert.equal(step.state.active, false);

  // Stale data (older than 15 minutes) never triggers. Exactly 15 minutes is still fresh;
  // a hidden tab enters the episode without firing or consuming it.
  step = advanceBzPreWarning(
    state,
    sample({ observedAtMs: T0 - 15 * 60_000 - 1, bzGsm: -12 }),
    T0,
    true,
  );
  assert.equal(step.trigger, false);
  assert.equal(step.state.active, false);
  step = advanceBzPreWarning(
    state,
    sample({ observedAtMs: T0 - 15 * 60_000, bzGsm: -8 }),
    T0,
    false,
  );
  assert.equal(step.trigger, false);
  assert.equal(step.state.active, true);
  assert.equal(step.state.triggeredForEpisode, false);
  assert.equal(bzPreWarningPhase(step.state), "armed");
  state = step.state;

  // Hidden and only holding (-6 nT) stays active without firing; visible without the entry
  // condition still does not fire.
  step = advanceBzPreWarning(state, sample({ bzGsm: -6, speedKmS: 480 }), T0 + 60_000, false);
  assert.equal(step.trigger, false);
  assert.equal(step.state.active, true);
  assert.equal(step.state.triggeredForEpisode, false);
  state = step.state;
  step = advanceBzPreWarning(state, sample({ bzGsm: -6, speedKmS: 480 }), T0 + 120_000, true);
  assert.equal(step.trigger, false);
  assert.equal(step.state.active, true);
  state = step.state;

  // Fresh data reaches -8 nT while visible: fires exactly once with timestamp and reason.
  step = advanceBzPreWarning(state, sample({ bzGsm: -8 }), T0 + 180_000, true);
  assert.equal(step.trigger, true);
  assert.equal(step.state.lastTriggeredAtMs, T0 + 180_000);
  assert.deepEqual(step.state.lastReasons, ["bz_south"]);
  assert.equal(step.state.lastBzGsm, -8);
  assert.equal(step.state.active, true);
  assert.equal(step.state.triggeredForEpisode, true);
  assert.equal(bzPreWarningPhase(step.state), "triggered");
  state = step.state;

  // Same episode: stronger values and both thresholds do not nag again.
  step = advanceBzPreWarning(state, sample({ bzGsm: -12, speedKmS: 620 }), T0 + 240_000, true);
  assert.equal(step.trigger, false);
  assert.equal(step.state, state);

  // Hysteresis: Bz -5 nT and speed 500 km/s still hold. Stale data neither triggers nor clears.
  step = advanceBzPreWarning(
    state,
    sample({ bzGsm: -5, speedKmS: 500 }),
    T0 + 300_000,
    true,
  );
  assert.equal(step.trigger, false);
  assert.equal(step.state.active, true);
  assert.equal(step.state.triggeredForEpisode, true);
  step = advanceBzPreWarning(
    state,
    sample({ observedAtMs: T0 - 16 * 60_000, bzGsm: 0, speedKmS: 300 }),
    T0,
    true,
  );
  assert.equal(step.trigger, false);
  assert.equal(step.state, state);

  // Just below both hold thresholds clears the episode and re-arms it.
  step = advanceBzPreWarning(
    state,
    sample({ bzGsm: -4.9, speedKmS: 499 }),
    T0 + 360_000,
    true,
  );
  assert.equal(step.trigger, false);
  assert.equal(step.state.active, false);
  assert.equal(step.state.triggeredForEpisode, false);
  assert.equal(bzPreWarningPhase(step.state), "armed");
  assert.equal(step.state.lastTriggeredAtMs, T0 + 180_000);
  state = step.state;

  // New episode triggered by speed only at the exact threshold.
  step = advanceBzPreWarning(state, sample({ bzGsm: 0, speedKmS: 550 }), T0 + 420_000, true);
  assert.equal(step.trigger, true);
  assert.deepEqual(step.state.lastReasons, ["speed_high"]);
  assert.equal(formatBzPreWarningReason(step.state), "Sonnenwind 550 km/s (schnell)");
  state = step.state;

  // Clear, then trigger with both reasons stored together.
  step = advanceBzPreWarning(state, sample({ bzGsm: -2, speedKmS: 450 }), T0 + 480_000, true);
  assert.equal(step.state.active, false);
  state = step.state;
  step = advanceBzPreWarning(
    state,
    sample({ bzGsm: -9.5, speedKmS: 560 }),
    T0 + 540_000,
    true,
  );
  assert.equal(step.trigger, true);
  assert.deepEqual(step.state.lastReasons, ["bz_south", "speed_high"]);
  assert.equal(
    formatBzPreWarningReason(step.state),
    "Bz −9,5 nT (stark südlich) und Sonnenwind 560 km/s (schnell)",
  );
  state = step.state;

  // Missing values do not hold the episode and never trigger.
  step = advanceBzPreWarning(
    state,
    sample({ bzGsm: null, speedKmS: null }),
    T0 + 600_000,
    true,
  );
  assert.equal(step.trigger, false);
  assert.equal(step.state.active, false);
  state = step.state;

  // Invalid or missing observation times never trigger.
  step = advanceBzPreWarning(
    setBzPreWarningArmed(state, true),
    sample({ bzGsm: -15 }),
    Number.NaN,
    true,
  );
  assert.equal(step.trigger, false);
  step = advanceBzPreWarning(
    setBzPreWarningArmed(state, true),
    sample({ bzGsm: -15, observedAtMs: null }),
    T0,
    true,
  );
  assert.equal(step.trigger, false);
  assert.equal(step.state.active, false);

  // Disarming resets everything and stops further triggers.
  const disarmed = setBzPreWarningArmed(state, false);
  assert.deepEqual(disarmed, createBzPreWarningState());
  step = advanceBzPreWarning(disarmed, sample({ bzGsm: -15 }), T0, true);
  assert.equal(step.trigger, false);
  assert.equal(step.state, disarmed);
  assert.equal(
    formatBzPreWarningReason(createBzPreWarningState()),
    "Bz stark südlich oder Sonnenwind schnell",
  );
});
