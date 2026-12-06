import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { swVersionPlugin } from "./sw-version-plugin.ts";

export default defineConfig({
  server: {
    host: "0.0.0.0",
    port: 43123,
  },
  preview: {
    host: "0.0.0.0",
    port: 43123,
  },
  resolve: {
    tsconfigPaths: true,
  },
  ssr: {
    noExternal: ["@convex-dev/better-auth"],
  },
  plugins: [
    tailwindcss(),
    cloudflare({ viteEnvironment: { name: "ssr" } }),
    tanstackStart(),
    react(),
    swVersionPlugin(),
  ],
});
