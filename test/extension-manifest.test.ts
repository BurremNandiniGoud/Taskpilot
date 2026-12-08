import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const extensionRoot = new URL("../browser-extension/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("manifest.json", extensionRoot), "utf8"));

test("extension source is a complete Manifest V3 package", () => {
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.background.type, "module");
  assert.ok(existsSync(new URL("src/background/service-worker.ts", extensionRoot)));
  assert.ok(existsSync(new URL("src/content/content.ts", extensionRoot)));
  assert.ok(existsSync(new URL(manifest.action.default_popup, extensionRoot)));
  assert.ok(existsSync(new URL(manifest.side_panel.default_path, extensionRoot)));
  assert.ok(existsSync(new URL(manifest.options_page, extensionRoot)));
  assert.ok(manifest.permissions.includes("storage"));
  assert.ok(manifest.permissions.includes("sidePanel"));
  assert.ok(manifest.host_permissions.includes("https://api.openai.com/*"));
  assert.ok(manifest.host_permissions.includes("https://generativelanguage.googleapis.com/*"));
  assert.equal(manifest.externally_connectable, undefined);
  for (const script of manifest.content_scripts.flatMap((entry: { js: string[] }) => entry.js)) {
    assert.ok(existsSync(new URL(script, extensionRoot)), `${script} exists`);
  }
});

test("built extension contains every manifest page and script", () => {
  const builtRoot = new URL("../dist/", import.meta.url);
  const builtManifestPath = new URL("manifest.json", builtRoot);
  if (!existsSync(builtManifestPath)) return;
  const builtManifest = JSON.parse(readFileSync(builtManifestPath, "utf8"));
  const sidePanelHtml = readFileSync(new URL(builtManifest.side_panel.default_path, builtRoot), "utf8");
  assert.match(sidePanelHtml, /assets\/app-.*\.js/);
  assert.match(sidePanelHtml, /load <code>dist<\/code>/);
  const appScriptPath = sidePanelHtml.match(/src="([^"]+app-[^"]+\.js)"/)?.[1];
  assert.ok(appScriptPath, "side panel references its bundled React app");
  const appScript = readFileSync(new URL(appScriptPath, builtRoot), "utf8");
  assert.match(appScript, /jsx-runtime/);
  assert.doesNotMatch(appScript, /\bReact\.createElement\b/);
  const entries = [
    builtManifest.background.service_worker,
    builtManifest.action.default_popup,
    builtManifest.side_panel.default_path,
    builtManifest.options_page,
    ...builtManifest.content_scripts.flatMap((entry: { js: string[] }) => entry.js),
  ];
  for (const entry of entries) {
    assert.ok(existsSync(new URL(entry, builtRoot)), `${entry} exists in dist`);
  }
});
