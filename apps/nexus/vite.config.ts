import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Puerto fijo: Tauri lo referencia en src-tauri/tauri.conf.json (devUrl).
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
});
