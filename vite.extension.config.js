import { copyFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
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
    emptyOutDir: true,
    rollupOptions: {
      input: {
        popup: resolve(extensionRoot, "popup.html"),
        sidepanel: resolve(extensionRoot, "sidepanel.html"),
        options: resolve(extensionRoot, "options.html"),
        "service-worker": resolve(extensionRoot, "src/background/service-worker.ts"),
        "classroom-bridge": resolve(extensionRoot, "src/content/classroom-bridge.ts"),
      },
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]",
      },
    },
  },
  plugins: [{
    name: "copy-mv3-manifest",
    closeBundle() {
      copyFileSync(resolve(extensionRoot, "manifest.json"), resolve(outputDirectory, "manifest.json"));
    },
  }],
});
