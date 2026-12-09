import { configDefaults, defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { build } from "vite";
import { readFileSync } from "node:fs";

function notebookOfflineBundle() {
  let cached: Promise<string> | undefined;
  return {
    name: "dvnb-offline-runtime",
    resolveId(id: string) {
      return id === "virtual:dvnb-offline-runtime" ? "\0dvnb-offline-runtime" : null;
    },
    async load(id: string) {
      if (id !== "\0dvnb-offline-runtime") return null;
      cached ??= build({
        configFile: false,
        logLevel: "warn",
        define: { "process.env.NODE_ENV": JSON.stringify("production") },
        build: {
          write: false,
          minify: true,
          lib: { entry: "src/notebook/offlineRuntime.ts", name: "DvnbOffline", formats: ["iife"] },
        },
      }).then((result) => {
        const output = Array.isArray(result) ? result[0] : result;
        if (!("output" in output)) throw new Error("Offline chart runtime was not built.");
        const chunk = output.output.find((item) => item.type === "chunk");
        if (!chunk || chunk.type !== "chunk") throw new Error("Offline chart runtime is missing.");
        return `export const chartNotices=${JSON.stringify(readFileSync("public/third-party-charts.txt", "utf8"))}; export default ${JSON.stringify(chunk.code)}`;
      });
      return cached;
    },
  };
}

const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(async () => ({
  plugins: [react(), notebookOfflineBundle()],
  test: {
    environment: "jsdom",
    setupFiles: "./src/test/setup.ts",
    css: true,
    exclude: [...configDefaults.exclude, "e2e/**"],
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**", "**/fixtures/**", "**/.tmp/**", "**/artifacts/**"],
    },
  },
}));
