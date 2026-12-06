# Public OAuth client metadata

This small Worker serves `website/static/oauth/client-metadata.json` at
`https://ocade.in/oauth/client-metadata.json`. OAuth servers require the document's
`client_id` to equal its HTTPS URL and must receive the JSON without a redirect.
The older GitHub Pages addresses disagreed and did not establish a usable endpoint.

The Worker has no secrets, database bindings, account state or execution capability.
Only the exact metadata route uses it; the existing `ocade-web` application keeps
both catch-all routes. GET and HEAD serve cached JSON; writes are refused.

From the repository root, use the locked development toolchain:

```sh
pnpm --dir tests-js exec vitest run oauth-metadata-worker.test.mjs
pnpm --dir apps/desktop exec esbuild ../oauth-metadata/worker.mjs --bundle --format=esm --platform=browser --tsconfig-raw='{}' --outfile=../oauth-metadata/dist/worker.mjs
```

Wrangler can bundle the source using the colocated configuration. The connected
Cloudflare API can instead upload the built module with that configuration's
compatibility date and observability settings, then disable workers.dev and preview
URLs and attach the exact route. No production-site assets are replaced.

For rollback, remove only this Worker's exact metadata route. Keep the existing
`ocade.in/*` and `www.ocade.in/*` routes intact. Retain the prior module and metadata
receipts when updating. A successful upload/readback is not proof of public HTTPS
delivery; independently fetch the URL and exercise a real OAuth authorization flow
before accepting the production integration.
