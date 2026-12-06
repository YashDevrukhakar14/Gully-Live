import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { resolve } from "node:path";

export default defineConfig({
  root: resolve(__dirname),
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg"],
      manifest: {
        name: "Gully Live",
        short_name: "Gully",
        description: "Live sport, shared your way.",
        theme_color: "#101b17",
        background_color: "#101b17",
        display: "standalone",
        start_url: "/",
        icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" }]
      },
      workbox: { navigateFallback: "/index.html", globPatterns: ["**/*.{js,css,html,svg,json}"] }
    })
  ],
  resolve: { alias: { "@shared": resolve(__dirname, "../shared") } },
  server: { host: "0.0.0.0", port: 5173, proxy: { "/api": "http://localhost:3000", "/socket.io": { target: "http://localhost:3000", ws: true } } },
  build: { outDir: resolve(__dirname, "../dist"), emptyOutDir: true }
});
