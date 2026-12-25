import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import manifest from "../src/app/manifest.ts";

const PUBLIC_DIR = fileURLToPath(new URL("../public", import.meta.url));

test("web app manifest has installable fields and existing PNG icons", () => {
  const m = manifest();
  assert.equal(m.name, "Substurm-Vorhersage · Polarlicht");
  assert.equal(m.short_name, "Polarlicht");
  assert.equal(m.display, "standalone");
  assert.equal(m.id, "/");
  assert.equal(m.start_url, "/");
  assert.equal(m.scope, "/");
  assert.equal(m.theme_color, "#0b1020");
  assert.equal(m.background_color, "#0b1020");
  assert.equal(m.prefer_related_applications, undefined);

  const icons = m.icons ?? [];
  const anyIcons = icons.filter((icon) => icon.purpose === "any");
  const maskable = icons.filter((icon) => icon.purpose === "maskable");
  assert.ok(anyIcons.some((icon) => icon.sizes === "192x192" && icon.type === "image/png"));
  assert.ok(anyIcons.some((icon) => icon.sizes === "512x512" && icon.type === "image/png"));
  assert.ok(maskable.some((icon) => icon.sizes === "512x512" && icon.type === "image/png"));

  for (const icon of icons) {
    const rel = (icon.src ?? "").replace(/^\//, "");
    const file = `${PUBLIC_DIR}/${rel}`;
    assert.ok(existsSync(file), `missing icon file ${rel}`);
    const bytes = readFileSync(file);
    assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    const width = bytes.readUInt32BE(16);
    const height = bytes.readUInt32BE(20);
    assert.equal(`${width}x${height}`, icon.sizes);
    assert.ok(width >= 144, "icon must be at least 144 px for Chrome install");
  }

  // Additional icons linked from layout metadata.
  for (const [rel, size] of [
    ["icons/icon-32.png", 32],
    ["icons/apple-touch-icon.png", 180],
  ] as const) {
    const bytes = readFileSync(`${PUBLIC_DIR}/${rel}`);
    assert.equal(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`, `${size}x${size}`);
  }
});
