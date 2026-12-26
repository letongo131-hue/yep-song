import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Relative base: the same build works on any GitHub Pages address.
export default defineConfig({
  base: "./",
  plugins: [react()],
  build: {
    target: ["es2020", "chrome87", "safari14"], // Zalo's built-in browser can be old
    rollupOptions: { input: { player: "index.html", screen: "screen.html", host: "host.html" } },
  },
});
