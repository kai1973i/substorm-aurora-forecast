import test from "node:test";
import assert from "node:assert/strict";
import { formatBuildId } from "../src/lib/app-version.ts";
import {
  isNewerPwaVersion,
  parsePwaVersionInfo,
  pwaVersionUrl,
  type PwaVersionInfo,
} from "../src/lib/pwa-update.ts";

const current: PwaVersionInfo = {
  version: "1.0.0",
  build: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  builtAt: "2026-12-25T10:00:00.000Z",
};

test("version.json parser accepts valid payloads and rejects broken files", () => {
  assert.deepEqual(parsePwaVersionInfo(current), current);
  assert.equal(parsePwaVersionInfo(null), null);
  assert.equal(parsePwaVersionInfo({ version: "", build: "aaaaaaa", builtAt: current.builtAt }), null);
  assert.equal(parsePwaVersionInfo({ version: "1.0.1", build: "", builtAt: current.builtAt }), null);
  assert.equal(parsePwaVersionInfo({ version: "1.0.1", build: "bbbbbbb", builtAt: "gestern" }), null);
  assert.equal(parsePwaVersionInfo({ version: 1, build: "bbbbbbb", builtAt: current.builtAt }), null);
});

test("update check flags newer builds and ignores identical or stale version files", () => {
  assert.equal(isNewerPwaVersion(current, current), false);
  assert.equal(formatBuildId(current.build), "aaaaaaa");

  assert.equal(
    isNewerPwaVersion(
      { version: "1.0.0", build: "bbbbbbb", builtAt: "2026-12-25T10:05:00.000Z" },
      current,
    ),
    true,
    "a later build with the same version number is an update",
  );
  assert.equal(
    isNewerPwaVersion(
      { version: "1.0.1", build: "bbbbbbb", builtAt: "2026-12-25T10:05:00.000Z" },
      current,
    ),
    true,
  );
  assert.equal(
    isNewerPwaVersion(
      { version: "1.0.0", build: "bbbbbbb", builtAt: "2026-12-25T09:55:00.000Z" },
      current,
    ),
    false,
    "a stale cached version.json must not prompt while the open build is newer",
  );
  assert.equal(
    isNewerPwaVersion(
      { version: "1.1.0", build: "bbbbbbb", builtAt: current.builtAt },
      current,
    ),
    true,
    "without differing build times, a higher SemVer version wins",
  );
  assert.equal(
    isNewerPwaVersion(
      { version: "0.9.0", build: "bbbbbbb", builtAt: current.builtAt },
      current,
    ),
    false,
  );
});

test("version file URL follows the configured base path", () => {
  const previous = process.env.NEXT_PUBLIC_BASE_PATH;
  try {
    delete process.env.NEXT_PUBLIC_BASE_PATH;
    assert.equal(pwaVersionUrl(), "/version.json");
    process.env.NEXT_PUBLIC_BASE_PATH = "/substorm-aurora-forecast/";
    assert.equal(pwaVersionUrl(), "/substorm-aurora-forecast/version.json");
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_BASE_PATH;
    else process.env.NEXT_PUBLIC_BASE_PATH = previous;
  }
});
