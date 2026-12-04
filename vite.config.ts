import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const proxy = {
  "/api/echo/token": {
    target: "http://127.0.0.1:8000",
    changeOrigin: false,
    rewrite: () => "/api/token",
  },
  "/api/manifest": {
    target: "http://127.0.0.1:8088",
    changeOrigin: false,
  },
};

export default defineConfig({
  plugins: [react()],
  server: { proxy },
  preview: { proxy },
  build: {
    target: "es2022",
    sourcemap: false,
    assetsInlineLimit: 0,
  },
});
