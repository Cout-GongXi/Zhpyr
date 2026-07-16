import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

const codemirrorCorePackages = [
  "@codemirror/autocomplete",
  "@codemirror/commands",
  "@codemirror/lang-markdown",
  "@codemirror/language",
  "@codemirror/state",
  "@codemirror/view",
  "@lezer/common",
  "@lezer/highlight",
  "@lezer/lr",
  "@lezer/markdown",
];

export default defineConfig({
  plugins: [vue()],
  resolve: {
    dedupe: [
      "@codemirror/autocomplete",
      "@codemirror/commands",
      "@codemirror/lang-markdown",
      "@codemirror/language",
      "@codemirror/state",
      "@codemirror/view",
      "@lezer/common",
      "@lezer/highlight",
      "@lezer/markdown",
    ],
  },
  test: {
    include: ["tests/**/*.test.ts"],
    exclude: ["milkup-main/**", "node_modules/**", "src-tauri/target/**"],
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
  },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  build: {
    target: process.env.TAURI_ENV_PLATFORM === "windows" ? "chrome105" : "safari13",
    minify: process.env.TAURI_ENV_DEBUG ? false : "esbuild",
    sourcemap: Boolean(process.env.TAURI_ENV_DEBUG),
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/node_modules/vue/") || id.includes("/node_modules/pinia/")) {
            return "vue";
          }
          if (id.includes("/packages/atomic-editor/")) {
            return "atomic-editor";
          }
          if (codemirrorCorePackages.some((packageName) =>
            id.includes(`/node_modules/${packageName}/`)
          )) {
            return "codemirror";
          }
        },
      },
    },
    // Mermaid diagram implementations are lazy route-like chunks. The two
    // largest optional renderers stay below this ceiling and never enter the
    // editor's initial Atomic/CodeMirror path.
    chunkSizeWarningLimit: 700,
  },
});
