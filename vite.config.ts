import { resolve } from "node:path";
import { defineConfig } from "vite";

const root = resolve(import.meta.dirname, "web");

export default defineConfig({
  root,
  publicDir: resolve(import.meta.dirname, "public"), // sample images and stored results
  input: {
    reader: resolve(root, "index.html"),
    scorecard: resolve(root, "scorecard.html"),
    notFound: resolve(root, "404.html"),
  },
  build: { outDir: resolve(import.meta.dirname, "dist"), emptyOutDir: true },
  server: { proxy: { "/api": "http://127.0.0.1:8787" } }, // pnpm dev:worker serves the API
});
