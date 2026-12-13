import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";

// TanStack Start renders on the server and Nitro builds the Cloudflare Worker module
// (`cloudflare-module` preset). The bundle's Worker is named `ocade-web` (see wrangler.jsonc).
export default defineConfig({
  plugins: [tanstackStart(), nitro({ preset: "cloudflare-module" }), viteReact()],
});
