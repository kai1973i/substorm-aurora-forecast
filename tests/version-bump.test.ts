import test from "node:test";
import assert from "node:assert/strict";
import {
  autoBumpAllowed,
  bumpVersion,
  classifyVersionBump,
  countsTowardVersionEffort,
  effortLines,
  hasBreakingChange,
} from "../src/lib/version-bump.ts";

test("effort counts code, docs, workflows and package.json but not generated data or lockfiles", () => {
  for (const path of [
    "src/app/page.tsx",
    "src/lib/version-bump.ts",
    "tests/version-bump.test.ts",
    "scripts/bump-version.mts",
    ".github/workflows/deploy.yml",
    "README.md",
    "package.json",
    "public/sw.js",
  ]) {
    assert.equal(countsTowardVersionEffort(path), true, path);
  }
  for (const path of [
    "package-lock.json",
    "public/data/places.json",
    "public/models/substorm-onset/live_models.json",
    "src/lib/probabilistic-model.json",
    "public/icons/icon-192.png",
    "next-env.d.ts",
    "src/types/global.d.ts",
    "tsconfig.tsbuildinfo",
  ]) {
    assert.equal(countsTowardVersionEffort(path), false, path);
  }
});

test("effortLines sums added and deleted lines of counted files only", () => {
  assert.equal(
    effortLines([
      { path: "src/a.ts", added: 10, deleted: 2 },
      { path: "README.md", added: 3, deleted: 4 },
      { path: "package-lock.json", added: 500, deleted: 400 },
      { path: "public/data/x.json", added: 900, deleted: 0 },
    ]),
    19,
  );
  assert.equal(effortLines([]), 0);
});

test("effort thresholds choose patch, minor or major", () => {
  assert.equal(classifyVersionBump(0), "none");
  assert.equal(classifyVersionBump(1), "patch");
  assert.equal(classifyVersionBump(99), "patch");
  assert.equal(classifyVersionBump(100), "minor");
  assert.equal(classifyVersionBump(999), "minor");
  assert.equal(classifyVersionBump(1000), "major");
  assert.equal(classifyVersionBump(5000), "major");
  assert.equal(classifyVersionBump(5, true), "major");
  assert.equal(classifyVersionBump(0, true), "major");
});

test("breaking change markers in commit messages force a major bump", () => {
  assert.equal(hasBreakingChange("Normale Nachricht ohne Marker"), false);
  assert.equal(hasBreakingChange("Betrifft etwas Wichtiges"), false);
  assert.equal(hasBreakingChange("feat: neues Oval\n\nBREAKING CHANGE: Antwortformat geändert"), true);
  assert.equal(hasBreakingChange("BREAKING-CHANGE: alt"), true);
  assert.equal(hasBreakingChange("feat(api)!: Antwortformat geändert"), true);
  assert.equal(hasBreakingChange("fix: Ausrufezeichen ohne Bedeutung!"), false);
});

test("a version already changed in the push is kept as an explicit release", () => {
  assert.equal(autoBumpAllowed("1.0.0", "1.0.0"), true);
  assert.equal(autoBumpAllowed(null, "1.0.0"), true);
  assert.equal(autoBumpAllowed("1.0.0", "2.0.0"), false);
  assert.equal(autoBumpAllowed("1.0.0", " 1.1.0 "), false);
});

test("version bumps reset lower parts and reject invalid versions", () => {
  assert.equal(bumpVersion("1.0.0", "none"), "1.0.0");
  assert.equal(bumpVersion("1.0.0", "patch"), "1.0.1");
  assert.equal(bumpVersion("1.2.3", "patch"), "1.2.4");
  assert.equal(bumpVersion("1.2.3", "minor"), "1.3.0");
  assert.equal(bumpVersion("1.9.9", "minor"), "1.10.0");
  assert.equal(bumpVersion("1.2.3", "major"), "2.0.0");
  assert.equal(bumpVersion(" 1.2.3 ", "patch"), "1.2.4");
  assert.throws(() => bumpVersion("eins", "patch"), /Ungültige SemVer-Version/);
});
