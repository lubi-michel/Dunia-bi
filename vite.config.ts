import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  clearScreen: false,
  server: {
    port: 3000,
    strictPort: true,
    // Le moteur local est joignable via le même origine que la page :
    // le preview navigateur fonctionne même quand 127.0.0.1 ne désigne pas la VM.
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8747",
        changeOrigin: true,
      },
    },
    watch: {
      ignored: ["**/src-tauri/**", "**/python-engine/**", "**/.venv/**", "**/.dunia/**"],
    },
  },
  build: {
    target: "es2022",
    outDir: "dist",
  },
});
