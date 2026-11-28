import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Tauri mobile dev serves on the LAN host it injects.
const host = process.env.TAURI_DEV_HOST;

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  optimizeDeps: { exclude: ["maplibre-gl"] },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    proxy: mode === "demo" ? { "/api": process.env.SCHOLARITY_LOCAL_API || "http://127.0.0.1:8787" } : undefined,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  envPrefix: ["VITE_", "TAURI_ENV_*"],
  build: { target: "es2021", sourcemap: !!process.env.TAURI_ENV_DEBUG },
}));
