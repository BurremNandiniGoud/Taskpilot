import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Script } from "node:vm";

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
  assert.ok(manifest.permissions.includes("scripting"));
  assert.ok(manifest.permissions.includes("activeTab"));
  assert.ok(manifest.optional_host_permissions.includes("https://www.youtube.com/*"));
  assert.ok(!manifest.host_permissions.includes("https://www.youtube.com/*"));
  assert.ok(manifest.host_permissions.includes("https://api.openai.com/*"));
  assert.ok(manifest.host_permissions.includes("https://generativelanguage.googleapis.com/*"));
  assert.deepEqual(manifest.externally_connectable, {
    matches: ["http://127.0.0.1:5173/*"],
  });
  for (const script of manifest.content_scripts.flatMap((entry: { js: string[] }) => entry.js)) {
    const source = script === "classroom-bridge.js" ? "src/content/classroom-bridge.ts" :
      script === "content.js" ? "src/content/content.ts" : script;
    assert.ok(existsSync(new URL(source, extensionRoot)), `${source} exists`);
  }
});

test("built extension contains every manifest page and script", () => {
  const builtDirectory = process.env.TASKPILOT_BUILD_OUT_DIR
    ? resolve(process.env.TASKPILOT_BUILD_OUT_DIR)
    : fileURLToPath(new URL("../dist/", import.meta.url));
  const builtRoot = pathToFileURL(`${builtDirectory}${sep}`);
  const builtManifestPath = new URL("manifest.json", builtRoot);
  if (!existsSync(builtManifestPath)) return;
  const builtManifest = JSON.parse(readFileSync(builtManifestPath, "utf8"));
  for (const entry of builtManifest.content_scripts) {
    for (const script of entry.js) assert.ok(existsSync(new URL(script, builtRoot)), script);
  }
  assert.deepEqual(builtManifest.externally_connectable, manifest.externally_connectable);
  assert.deepEqual(builtManifest.permissions, manifest.permissions);
  assert.deepEqual(builtManifest.host_permissions, manifest.host_permissions);
  assert.deepEqual(builtManifest.optional_host_permissions, manifest.optional_host_permissions);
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
  const contentScript = readFileSync(new URL("content.js", builtRoot), "utf8");
  assert.doesNotThrow(
    () => new Script(contentScript, { filename: "content.js" }),
    "content.js must parse as a classic script without static imports or exports",
  );
});
