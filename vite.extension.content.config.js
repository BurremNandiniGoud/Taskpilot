import { Script } from "node:vm";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));
const extensionRoot = resolve(projectRoot, "browser-extension");
const outputDirectory = resolve(projectRoot, process.env.TASKPILOT_BUILD_OUT_DIR || "dist");

export default defineConfig({
  root: extensionRoot,
  base: "./",
  publicDir: false,
  esbuild: {
    jsx: "automatic",
  },
  build: {
    outDir: outputDirectory,
    emptyOutDir: false,
    rollupOptions: {
      input: resolve(extensionRoot, "src/content/content.ts"),
      output: {
        entryFileNames: "content.js",
        format: "iife",
        name: "TaskPilotContentScript",
        inlineDynamicImports: true,
      },
    },
  },
  plugins: [{
    name: "verify-classic-content-script",
    generateBundle(_options, bundle) {
      const contentScript = bundle["content.js"];
      if (!contentScript || contentScript.type !== "chunk") {
        throw new Error("The extension build did not emit content.js.");
      }
      new Script(contentScript.code, { filename: "content.js" });
    },
  }],
});
