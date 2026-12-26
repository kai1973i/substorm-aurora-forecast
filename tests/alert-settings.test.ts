import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ALERT_STORAGE_KEY,
  ALERT_THRESHOLD_DEFAULT,
  ALERT_THRESHOLD_VALUES,
  DEFAULT_ALERT_SETTINGS,
  normalizeAlertThreshold,
  parseAlertSettings,
  serializeAlertSettings,
} from "../src/lib/alert-settings.ts";

test("alert settings use a versioned key and safe defaults", () => {
  assert.equal(ALERT_STORAGE_KEY, "substorm-alert-v1");
  assert.deepEqual(DEFAULT_ALERT_SETTINGS, {
    observerAlert: false,
    bzPreWarning: false,
    systemNotify: false,
    threshold: 0.5,
  });
  assert.deepEqual(parseAlertSettings(null), DEFAULT_ALERT_SETTINGS);
  assert.deepEqual(parseAlertSettings(""), DEFAULT_ALERT_SETTINGS);
  assert.deepEqual(parseAlertSettings("{broken"), DEFAULT_ALERT_SETTINGS);
  assert.deepEqual(parseAlertSettings("[]"), DEFAULT_ALERT_SETTINGS);
  assert.deepEqual(parseAlertSettings("null"), DEFAULT_ALERT_SETTINGS);
});

test("alert settings accept only real booleans and known thresholds", () => {
  assert.deepEqual(
    parseAlertSettings(
      JSON.stringify({
        observerAlert: 1,
        bzPreWarning: "true",
        systemNotify: true,
        threshold: 0.4,
      }),
    ),
    { observerAlert: false, bzPreWarning: false, systemNotify: true, threshold: 0.4 },
  );
  for (const threshold of ALERT_THRESHOLD_VALUES) {
    assert.equal(normalizeAlertThreshold(threshold), threshold);
  }
  for (const invalid of [undefined, null, "0.3", Number.NaN, 0.25, 0.7, -1, 2]) {
    assert.equal(normalizeAlertThreshold(invalid), ALERT_THRESHOLD_DEFAULT);
  }
  assert.equal(normalizeAlertThreshold(0.30000000000000004), 0.3);
  assert.deepEqual(
    parseAlertSettings(JSON.stringify({ observerAlert: true, threshold: 0.25 })),
    { ...DEFAULT_ALERT_SETTINGS, observerAlert: true },
  );
});

test("alert settings serialize normalized JSON and round-trip", () => {
  const saved = {
    observerAlert: true,
    bzPreWarning: true,
    systemNotify: true,
    threshold: 0.2,
  };
  assert.equal(
    serializeAlertSettings(saved),
    JSON.stringify({
      observerAlert: true,
      bzPreWarning: true,
      systemNotify: true,
      threshold: 0.2,
    }),
  );
  assert.deepEqual(parseAlertSettings(serializeAlertSettings(saved)), saved);
  assert.deepEqual(
    parseAlertSettings(serializeAlertSettings({ ...DEFAULT_ALERT_SETTINGS, threshold: 0.55 })),
    DEFAULT_ALERT_SETTINGS,
  );
});
