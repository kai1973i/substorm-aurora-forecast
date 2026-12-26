import { test } from "node:test";
import assert from "node:assert/strict";
import {
  QUICK_ELEVATED_PROBABILITY,
  QUICK_MAX_DATA_AGE_MINUTES,
  QUICK_TITLES,
  deriveQuickStatus,
  trendDirection,
  type QuickStatusInput,
} from "../src/lib/outdoor-status.ts";
import {
  DEFAULT_OUTDOOR_SETTINGS,
  DIMMER_MAX,
  OUTDOOR_STORAGE_KEY,
  adjustDimmer,
  clampDimmer,
  dimmerOpacity,
  outdoorBootScript,
  parseOutdoorSettings,
  serializeOutdoorSettings,
} from "../src/lib/outdoor-settings.ts";
import {
  DARK_SUN_ALT_DEG,
  computeLocalSky,
  isValidCoordinates,
  solarAltitudeDeg,
} from "../src/lib/local-sky.ts";

function input(overrides: Partial<QuickStatusInput> = {}): QuickStatusInput {
  return {
    probability: 0.8,
    threshold: 0.5,
    trendPp: 0,
    sunAlt: -20,
    cloudPct: 10,
    cloudState: "ok",
    locationValid: true,
    dataAgeMinutes: 3,
    ...overrides,
  };
}

test("quick status recommends observing only with alarm, darkness and usable clouds", () => {
  const observe = deriveQuickStatus(input());
  assert.equal(observe.verdict, "observe");
  assert.equal(observe.title, QUICK_TITLES.observe);
  assert.equal(observe.alarm, true);
  assert.equal(observe.isDark, true);
  assert.equal(observe.cloudKnown, true);
  assert.equal(observe.cloudHeavy, false);
  assert.match(observe.reason, /Alarm aktiv/);
  assert.match(observe.reason, /dunkel/);
  assert.match(observe.reason, /10 %/);
  assert.match(observe.reason, /Norden/);

  // 99.77 % must stay 99.8 % in the reason and must not be rounded up to 100 %.
  const almostCertain = deriveQuickStatus(input({ probability: 0.9977 }));
  assert.equal(almostCertain.verdict, "observe");
  assert.match(almostCertain.reason, /99,8 %/);
  assert.doesNotMatch(almostCertain.reason, /100 %/);

  // Exactly at the threshold counts as alarm; exactly at 80 % cloud blocks.
  assert.equal(deriveQuickStatus(input({ probability: 0.5 })).verdict, "observe");
  assert.equal(deriveQuickStatus(input({ sunAlt: DARK_SUN_ALT_DEG - 0.01 })).verdict, "observe");
  assert.equal(deriveQuickStatus(input({ cloudPct: 79.9 })).verdict, "observe");

  // Different user threshold changes the alarm state without touching the model.
  const highThreshold = deriveQuickStatus(input({ probability: 0.55, threshold: 0.6 }));
  assert.equal(highThreshold.verdict, "standby");
  assert.equal(highThreshold.alarm, false);
  assert.equal(highThreshold.effectiveThreshold, 0.6);
  assert.match(highThreshold.reason, /unter der Schwelle 60 %/);
});

test("alarm without usable local conditions stays cautious instead of claiming observe", () => {
  const loading = deriveQuickStatus(input({ cloudPct: null, cloudState: "loading" }));
  assert.equal(loading.verdict, "standby");
  assert.equal(loading.alarm, true);
  assert.equal(loading.cloudKnown, false);
  assert.equal(loading.cloudHeavy, null);
  assert.match(loading.reason, /Bewölkung wird noch geladen/);

  const cloudError = deriveQuickStatus(input({ cloudPct: null, cloudState: "error" }));
  assert.equal(cloudError.verdict, "standby");
  assert.match(cloudError.reason, /nicht verfügbar/);
  assert.match(cloudError.reason, /selbst nach oben/);

  // cloudState "ok" with a missing value is never treated as clear sky.
  const cloudMissing = deriveQuickStatus(input({ cloudPct: null, cloudState: "ok" }));
  assert.equal(cloudMissing.verdict, "standby");
  assert.equal(cloudMissing.cloudKnown, false);
  assert.match(cloudMissing.reason, /nicht verfügbar/);

  const noLocation = deriveQuickStatus(
    input({ locationValid: false, sunAlt: null, cloudPct: null, cloudState: "no-location" }),
  );
  assert.equal(noLocation.verdict, "standby");
  assert.equal(noLocation.isDark, null);
  assert.match(noLocation.reason, /gültigen Standort/);

  // Valid coordinates but local sky not computed yet: still not "observe".
  const sunUnknown = deriveQuickStatus(input({ sunAlt: null, cloudPct: 10, cloudState: "ok" }));
  assert.equal(sunUnknown.verdict, "standby");
  assert.equal(sunUnknown.isDark, null);
  assert.match(sunUnknown.reason, /noch berechnet/);
});

test("daylight or heavy clouds block the window, even during an alarm", () => {
  const day = deriveQuickStatus(input({ sunAlt: -6 }));
  assert.equal(day.verdict, "no_window");
  assert.equal(day.title, QUICK_TITLES.no_window);
  assert.equal(day.alarm, true);
  assert.equal(day.isDark, false);
  assert.match(day.reason, /Alarm aktiv/);
  assert.match(day.reason, /zu hell/);

  const bright = deriveQuickStatus(input({ sunAlt: 12.4 }));
  assert.equal(bright.verdict, "no_window");
  assert.match(bright.reason, /\+12°/);

  const cloudy = deriveQuickStatus(input({ cloudPct: 80 }));
  assert.equal(cloudy.verdict, "no_window");
  assert.equal(cloudy.cloudHeavy, true);
  assert.match(cloudy.reason, /Alarm aktiv/);
  assert.match(cloudy.reason, /stark bewölkt \(80 %\)/);

  const both = deriveQuickStatus(input({ sunAlt: 5, cloudPct: 95 }));
  assert.equal(both.verdict, "no_window");
  assert.match(both.reason, /zu hell/);
  assert.match(both.reason, /stark bewölkt/);
});

test("below threshold distinguishes elevated standby from a low no-window", () => {
  const elevated = deriveQuickStatus(input({ probability: QUICK_ELEVATED_PROBABILITY }));
  assert.equal(elevated.verdict, "standby");
  assert.equal(elevated.title, QUICK_TITLES.standby);
  assert.equal(elevated.alarm, false);
  assert.match(elevated.reason, /erhöht/);

  const justBelow = deriveQuickStatus(input({ probability: 0.499 }));
  assert.equal(justBelow.verdict, "standby");
  assert.match(justBelow.reason, /unter der Schwelle 50 %/);

  const low = deriveQuickStatus(input({ probability: 0.149 }));
  assert.equal(low.verdict, "no_window");
  assert.equal(low.alarm, false);
  assert.match(low.reason, /niedrig/);
  assert.match(low.reason, /14,9 %/);

  // Zero is a real value, not a missing value.
  const zero = deriveQuickStatus(input({ probability: 0 }));
  assert.equal(zero.verdict, "no_window");
  assert.equal(zero.alarm, false);
  assert.match(zero.reason, /0 %/);

  const lowCloudy = deriveQuickStatus(input({ probability: 0.4, threshold: 0.6, cloudPct: 90 }));
  assert.equal(lowCloudy.verdict, "no_window");
  assert.match(lowCloudy.reason, /Stark bewölkt/);
  assert.match(lowCloudy.reason, /unter der Schwelle 60 %/);

  const lowDay = deriveQuickStatus(input({ probability: 0.05, sunAlt: 3 }));
  assert.equal(lowDay.verdict, "no_window");
  assert.match(lowDay.reason, /zu hell/);
});

test("missing, invalid or stale data never produces a verdict", () => {
  const noProbability = deriveQuickStatus(input({ probability: null }));
  assert.equal(noProbability.verdict, "unknown");
  assert.equal(noProbability.title, QUICK_TITLES.unknown);
  assert.equal(noProbability.alarm, null);
  assert.match(noProbability.reason, /fehlen gerade Daten/);

  for (const bad of [Number.NaN, -0.1, 1.1, Number.POSITIVE_INFINITY]) {
    assert.equal(deriveQuickStatus(input({ probability: bad })).verdict, "unknown");
  }

  // Data age exactly at the limit is still allowed; one minute more is not.
  const atLimit = deriveQuickStatus(
    input({ dataAgeMinutes: QUICK_MAX_DATA_AGE_MINUTES }),
  );
  assert.equal(atLimit.verdict, "observe");
  const stale = deriveQuickStatus(
    input({ dataAgeMinutes: QUICK_MAX_DATA_AGE_MINUTES + 1 }),
  );
  assert.equal(stale.verdict, "unknown");
  assert.equal(stale.alarm, null);
  assert.match(stale.reason, /16 Minuten alt/);
  assert.match(stale.reason, /Grenze 15 Minuten/);
  // 15.9 minutes floors to 15 and must not show "15 Minuten alt (Grenze 15)".
  assert.equal(deriveQuickStatus(input({ dataAgeMinutes: 15.9 })).verdict, "observe");
});

test("invalid thresholds fall back to 0.5 and trend direction uses a 2 pp dead band", () => {
  const invalid = deriveQuickStatus(input({ probability: 0.5, threshold: Number.NaN }));
  assert.equal(invalid.effectiveThreshold, 0.5);
  assert.equal(invalid.alarm, true);
  assert.equal(deriveQuickStatus(input({ threshold: 0 })).effectiveThreshold, 0.5);
  assert.equal(deriveQuickStatus(input({ threshold: 1.5 })).effectiveThreshold, 0.5);

  assert.equal(trendDirection(2), "rising");
  assert.equal(trendDirection(-2), "falling");
  assert.equal(trendDirection(1.99), "steady");
  assert.equal(trendDirection(-1.99), "steady");
  assert.equal(trendDirection(0), "steady");
  assert.equal(trendDirection(null), null);
  assert.equal(trendDirection(Number.NaN), null);

  const rising = deriveQuickStatus(input({ trendPp: 3.4 }));
  assert.equal(rising.trend, "rising");
  assert.equal(rising.verdict, "observe");
  assert.equal(deriveQuickStatus(input({ trendPp: null })).trend, null);
});

test("outdoor settings: dimmer steps, clamping, parsing and roundtrip", () => {
  assert.equal(clampDimmer(0), 0);
  assert.equal(clampDimmer(43), 40);
  assert.equal(clampDimmer(45), 50);
  assert.equal(clampDimmer(-5), 0);
  assert.equal(clampDimmer(130), DIMMER_MAX);
  assert.equal(clampDimmer(Number.NaN), 0);
  assert.equal(clampDimmer("40"), 0);
  assert.equal(clampDimmer(null), 0);

  assert.equal(adjustDimmer(0, -10), 0);
  assert.equal(adjustDimmer(20, 10), 30);
  assert.equal(adjustDimmer(70, 10), 80);
  assert.equal(adjustDimmer(80, 10), 80);
  assert.equal(adjustDimmer(Number.NaN, 10), 10);
  assert.equal(adjustDimmer(30, Number.NaN), 30);

  assert.equal(dimmerOpacity(0), 0);
  assert.equal(dimmerOpacity(40), 0.4);
  assert.equal(dimmerOpacity(130), 0.8);

  assert.deepEqual(parseOutdoorSettings(null), DEFAULT_OUTDOOR_SETTINGS);
  assert.deepEqual(parseOutdoorSettings(""), DEFAULT_OUTDOOR_SETTINGS);
  assert.deepEqual(parseOutdoorSettings("{bad"), DEFAULT_OUTDOOR_SETTINGS);
  assert.deepEqual(parseOutdoorSettings("null"), DEFAULT_OUTDOOR_SETTINGS);
  assert.deepEqual(parseOutdoorSettings("[]"), DEFAULT_OUTDOOR_SETTINGS);
  assert.deepEqual(parseOutdoorSettings(JSON.stringify({ night: true, dimmer: 37 })), {
    night: true,
    dimmer: 40,
    collapsed: false,
  });
  assert.deepEqual(
    parseOutdoorSettings(JSON.stringify({ night: true, dimmer: 37, collapsed: true })),
    { night: true, dimmer: 40, collapsed: true },
  );
  assert.deepEqual(parseOutdoorSettings(JSON.stringify({ night: "true", dimmer: 200 })), {
    night: false,
    dimmer: 80,
    collapsed: false,
  });
  assert.deepEqual(parseOutdoorSettings(JSON.stringify({ night: 1, collapsed: "true" })), {
    night: false,
    dimmer: 0,
    collapsed: false,
  });
  assert.deepEqual(
    parseOutdoorSettings(serializeOutdoorSettings({ night: true, dimmer: 66, collapsed: true })),
    { night: true, dimmer: 70, collapsed: true },
  );
  assert.equal(
    serializeOutdoorSettings({ night: true, dimmer: 66, collapsed: true }),
    JSON.stringify({ night: true, dimmer: 70, collapsed: true }),
  );
});

test("boot script applies saved night mode and dimmer before first paint", () => {
  const script = outdoorBootScript();
  assert.ok(script.includes(OUTDOOR_STORAGE_KEY));
  const run = (stored: string | null) => {
    const dataset: Record<string, string> = {};
    const props: Record<string, string> = {};
    const localStorage = { getItem: (key: string) => (key === OUTDOOR_STORAGE_KEY ? stored : null) };
    const document = {
      documentElement: {
        dataset,
        style: {
          setProperty: (name: string, value: string) => {
            props[name] = value;
          },
        },
      },
    };
    new Function("localStorage", "document", script)(localStorage, document);
    return { dataset, props };
  };

  const saved = run(JSON.stringify({ night: true, dimmer: 45, collapsed: true }));
  assert.equal(saved.dataset.night, "true");
  assert.equal(saved.dataset.outdoorCollapsed, "true");
  assert.equal(saved.props["--dimmer-opacity"], "0.5");

  const clamped = run(JSON.stringify({ night: false, dimmer: 200 }));
  assert.equal(clamped.dataset.night, undefined);
  assert.equal(clamped.dataset.outdoorCollapsed, undefined);
  assert.equal(clamped.props["--dimmer-opacity"], "0.8");

  const expanded = run(JSON.stringify({ night: true, collapsed: false }));
  assert.equal(expanded.dataset.outdoorCollapsed, undefined);

  const negative = run(JSON.stringify({ night: false, dimmer: -20 }));
  assert.equal(negative.props["--dimmer-opacity"], "0");

  const empty = run(null);
  assert.deepEqual(empty.dataset, {});
  assert.deepEqual(empty.props, {});

  // Broken storage content must never throw and must not enable night mode.
  assert.doesNotThrow(() => run("{broken"));
  assert.deepEqual(run("{broken").dataset, {});
});

test("local sky geometry keeps the previous approximation and handles missing oval", () => {
  assert.equal(isValidCoordinates(60.17, 24.94), true);
  assert.equal(isValidCoordinates(90, 180), true);
  assert.equal(isValidCoordinates(-90, -180), true);
  assert.equal(isValidCoordinates(90.1, 0), false);
  assert.equal(isValidCoordinates(0, 180.1), false);
  assert.equal(isValidCoordinates(Number.NaN, 0), false);

  // Helsinki: dark December night, bright June midday.
  const winterNight = Date.UTC(2025, 11, 21, 22, 0, 0);
  const summerNoon = Date.UTC(2025, 5, 21, 9, 20, 0);
  const winterAlt = solarAltitudeDeg(60.17, 24.94, winterNight);
  const summerAlt = solarAltitudeDeg(60.17, 24.94, summerNoon);
  assert.ok(winterAlt < -40, `winter night altitude ${winterAlt}`);
  assert.ok(winterAlt < DARK_SUN_ALT_DEG);
  assert.ok(summerAlt > 45, `summer noon altitude ${summerAlt}`);

  const noOval = computeLocalSky(60.17, 24.94, winterNight, null);
  assert.ok(noOval);
  assert.ok(noOval!.gmLat > 55 && noOval!.gmLat < 68);
  assert.ok(noOval!.mlt >= 0 && noOval!.mlt < 24);
  assert.ok(Math.abs(noOval!.sunAlt - winterAlt) < 1e-9);
  assert.equal(noOval!.mainBoundary, null);
  assert.equal(noOval!.diffuseBoundary, null);

  const oval = {
    sectors: [
      { mlt: 0, equatorwardLat: 60, diffuseLat: 55 },
      { mlt: 6, equatorwardLat: 62, diffuseLat: 57 },
      { mlt: 12, equatorwardLat: 64, diffuseLat: 59 },
      { mlt: 18, equatorwardLat: 62, diffuseLat: 57 },
    ],
  };
  const withOval = computeLocalSky(60.17, 24.94, winterNight, oval);
  assert.ok(withOval);
  assert.ok(
    withOval!.mainBoundary !== null &&
      withOval!.mainBoundary >= 60 &&
      withOval!.mainBoundary <= 64,
  );
  assert.ok(
    withOval!.diffuseBoundary !== null &&
      withOval!.diffuseBoundary >= 55 &&
      withOval!.diffuseBoundary <= 59,
  );
  assert.equal(computeLocalSky(95, 24.94, winterNight, null), null);
  assert.equal(computeLocalSky(60.17, 24.94, Number.NaN, null), null);
});
