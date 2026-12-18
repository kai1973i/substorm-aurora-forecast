import assert from "node:assert/strict";
import test from "node:test";
import {
  findNearbyOvationProbability,
  getOvationNeighborhood,
  parseOvationForecast,
  solarElevationDegrees,
  solarLightCondition,
} from "../src/lib/local-visibility.ts";

test("OVATION parser rejects missing data and finds longitude-wrapped neighbors", () => {
  assert.throws(() => parseOvationForecast({}), /Zeitangaben oder Rasterdaten/);
  const forecast = parseOvationForecast({
    "Forecast Time": "2026-12-18T12:00:00Z",
    "Observation Time": "2026-12-18T11:30:00Z",
    coordinates: [[181, 65, 24.5]],
  });
  const result = findNearbyOvationProbability(forecast, {
    latitude: 65,
    longitude: -179,
  });
  assert.ok(result);
  assert.equal(result.probability, 24.5);
  assert.equal(result.distanceDegrees, 0);
  assert.equal(getOvationNeighborhood(forecast, { latitude: 65, longitude: -179 }).length, 1);
});

test("solar elevation distinguishes equatorial noon and midnight", () => {
  const location = { latitude: 0, longitude: 0 };
  const noon = solarElevationDegrees(location, Date.parse("2026-03-20T12:00:00Z"));
  const midnight = solarElevationDegrees(location, Date.parse("2026-03-20T00:00:00Z"));
  assert.ok(noon > 80);
  assert.ok(midnight < -80);
  assert.equal(solarLightCondition(20), "Tag");
  assert.match(solarLightCondition(-15), /dunkel/);
});
