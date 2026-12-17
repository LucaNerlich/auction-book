import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import macros from "unplugin-parcel-macros";
import optimizeLocales from "@react-aria/optimize-locales-plugin";

export default defineConfig({
  base: "./",
  server: { host: "0.0.0.0", port: 5173 },
  // @react-spectrum/s2/style is a build-time macro entry exported only under the
  // "node" condition. Vite's dependency scanner needs that condition or it fails
  // with "No known conditions for ./style". Macros still rewrite calls away before
  // anything ships to the browser.
  resolve: {
    conditions: ["node"],
  },
  plugins: [
    macros.vite(),
    react(),
    {
      ...optimizeLocales.vite({ locales: ["en-US"] }),
      enforce: "pre",
    },
  ],
  build: {
    target: ["es2022"],
    cssMinify: "lightningcss",
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (/macro-(.*)\.css$/.test(id) || /@react-spectrum\/s2\/.*\.css$/.test(id)) {
            return "s2-styles";
          }
        },
      },
    },
  },
});
