import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Production-only Content-Security-Policy. The dev server injects an inline
 * React Refresh preamble, which a strict policy must not allow, so the meta tag
 * is added at build time only. connect-src is derived from VITE_SUPABASE_URL so
 * the browser can reach exactly one Supabase project (https REST/Auth/Functions
 * and wss for Realtime). No inline script or style is emitted.
 */
function strictCsp(supabaseUrl: string): Plugin {
  const connect = ["'self'"];
  if (supabaseUrl) {
    const origin = new URL(supabaseUrl).origin;
    connect.push(origin, origin.replace(/^https:/, "wss:"));
  }
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src ${connect.join(" ")}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
  return {
    name: "ocade-site:strict-csp",
    apply: "build",
    transformIndexHtml: {
      order: "pre",
      handler: () => [
        {
          tag: "meta",
          injectTo: "head-prepend",
          attrs: { "http-equiv": "Content-Security-Policy", content: policy },
        },
      ],
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  return {
    plugins: [react(), strictCsp(env.VITE_SUPABASE_URL ?? "")],
    build: {
      target: "es2023",
      sourcemap: false,
      modulePreload: { polyfill: false },
    },
    server: { port: 5173, strictPort: true },
  };
});
