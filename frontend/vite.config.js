import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Output stays in `build/` so Vercel, CI and the e2e server keep working unchanged.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: { outDir: "build", sourcemap: false },
  server: { port: 3000, proxy: { "/api": "http://localhost:5000" } },
});
