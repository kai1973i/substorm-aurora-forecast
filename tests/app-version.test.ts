import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { formatAppVersion, formatBuildId } from "../src/lib/app-version.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

test("app version label uses the short commit hash and a local fallback", () => {
  assert.equal(formatBuildId("c8fe1e1a2b3c4d5e6f708192a3b4c5d6e7f80910"), "c8fe1e1");
  assert.equal(formatBuildId("ABC1234"), "abc1234");
  assert.equal(formatBuildId("local"), "lokal");
  assert.equal(formatBuildId(""), "lokal");
  assert.equal(
    formatAppVersion("1.0.0", "c8fe1e1a2b3c4d5e6f708192a3b4c5d6e7f80910"),
    "Version 1.0.0 · Build c8fe1e1",
  );
  assert.equal(formatAppVersion("1.0.0", "local"), "Version 1.0.0 · Build lokal");
});

test("package and lockfile keep one valid SemVer version", () => {
  const pkg = JSON.parse(readFileSync(`${ROOT}/package.json`, "utf8")) as { version?: unknown };
  const lock = JSON.parse(readFileSync(`${ROOT}/package-lock.json`, "utf8")) as {
    version?: unknown;
    packages?: Record<string, { version?: unknown }>;
  };
  assert.equal(typeof pkg.version, "string");
  assert.match(pkg.version as string, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/);
  assert.equal(lock.version, pkg.version);
  assert.equal(lock.packages?.[""]?.version, pkg.version);
});
