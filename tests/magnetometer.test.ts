import assert from "node:assert/strict";
import test from "node:test";
import {
  summarizeNetwork,
  type MagnetometerNetwork,
} from "../src/lib/magnetometer.ts";

test("regional summary ignores stale stations and reports robust medians", () => {
  const now = Date.parse("2026-12-18T12:00:00Z");
  const network: MagnetometerNetwork = {
    latestTime: now,
    error: null,
    stations: [
      {
        network: "USGS",
        code: "A",
        name: "A",
        latitude: 65,
        longitude: -150,
        times: [],
        x: [],
        deltaX: [],
        coveragePercent: 100,
        latest: { time: now, x: 1, deltaX: 10, change10: 4, change30: 7, change60: 9 },
      },
      {
        network: "USGS",
        code: "B",
        name: "B",
        latitude: 66,
        longitude: -151,
        times: [],
        x: [],
        deltaX: [],
        coveragePercent: 80,
        latest: {
          time: now - 60_000,
          x: 2,
          deltaX: 20,
          change10: 8,
          change30: 10,
          change60: 12,
        },
      },
      {
        network: "USGS",
        code: "OLD",
        name: "Old",
        latitude: 67,
        longitude: -152,
        times: [],
        x: [],
        deltaX: [],
        coveragePercent: 50,
        latest: {
          time: now - 11 * 60_000,
          x: 3,
          deltaX: 100,
          change10: 50,
          change30: 50,
          change60: 50,
        },
      },
    ],
  };
  assert.deepEqual(summarizeNetwork(network, now), {
    freshStations: 2,
    totalStations: 3,
    medianDeltaX: 15,
    medianChange10: 6,
    medianChange30: 8.5,
    medianChange60: 10.5,
  });
});
