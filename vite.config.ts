// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

// Production target: Vercel. `nitro.preset = "vercel"` writes `.vercel/output/` which Vercel
// picks up natively; without it the config wrapper defaults to `cloudflare-module` and the
// `.output/server/wrangler.json` bundle will not run on Vercel. Inside the Lovable sandbox the
// wrapper forces its own preset anyway, so this override only applies to real production builds.
export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  nitro: { preset: "vercel" },
});
