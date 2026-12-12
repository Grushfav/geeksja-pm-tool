import { bindings, defineConfig, defineWorker } from "cf/config";

const localApiUrl = "http://127.0.0.1:8787";

export default defineConfig(({ mode }) => ({
  worker: defineWorker({
    name: "geeksja-hub-web",
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-12-12",
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    observability: {
      enabled: true,
      traces: { enabled: true },
    },
    env: {
      ASSETS: bindings.assets(),
      // Same-account fetch to the Hono API Worker. Deploy that Worker first.
      API: bindings.worker({ worker: "geeksja-hub-api" }),
      // Used when the service binding is absent (local `next dev`).
      // Replace the production value with the deployed API origin before going live.
      API_URL: bindings.text(
        mode === "production" ? "https://geeksja-hub-api.example.workers.dev" : localApiUrl,
      ),
    },
  }),
}));
