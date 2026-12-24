import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  // Not "assets": some edge locations keep a wrong answer for that folder for a year.
  build: { target: "es2022", sourcemap: false, assetsDir: "app" },
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:8788",
      "/auth": "http://127.0.0.1:8788",
    },
  },
});
