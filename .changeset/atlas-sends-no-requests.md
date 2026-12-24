---
'@pyreon/atlas': minor
---

`atlas scan`, `atlas verify` and `atlas verify-browser` close the requests of the components they mount and click. Only `GET` and `HEAD` to the workbench's own origin (in the browser run), `data:` and `blob:` go through; everything else fails the way a lost connection does, so a component shows its failure state. The scenario still passes, and a `requests-suppressed` finding names the method, origin and path of what was closed.

- **What a scan closes:** `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, and every connection made through `node:http`, `node:https`, `node:http2`, `node:net` or `node:tls`; under Bun also the packages it has built in, such as `undici`, `node-fetch` and `ws`, and a `fetch` to `s3:`. It does not close UDP, worker threads, child processes, or (under Bun) the functions of the `Bun` object, such as `Bun.fetch` or `Bun.sql`, and `fetch.preconnect`. A scan under Bun says so in one line.
- **What the browser run closes:** everything the page, its frames and its workers send, every step of a redirect included.
- **Snapshots:** a component that shows data, images or fonts from another origin is now captured without them, so it may differ from its baseline.
- **Modules that wait for a request at their top level** (`await fetch(…)`) no longer load. Their checks skip with `load-needs-request`, which names the request. The first `atlas scan --check` against a catalog of an older version does not count these as a regression. Components that a scan finds by running their module (rocketstyle) are missing from the catalog in that case, and `--check` reports them as removed.
- **Failures that nobody handles:** a component that ignores the failure of a closed request (a rejected promise, or an `error` event without a listener, as with a bare `http.get`) does not end the scan. Another rejection it leaves unhandled after a closed request, while the scan runs, does not end it either, but is printed with its stack (by Node with the name of the scenario) and counted in the last line and in `--json` (`unhandledErrors`). Every other unhandled error ends the run with exit code 1, as before.

Answer the requests with a mock, or allow an origin with the new `allowRequests` in `atlas.config.ts` (`['https://sandbox.example.com']`, `'self'` for the workbench's own origin, `true` for all) or with `--allow-requests <origin,origin|all>` for one run. `atlas dev` closes nothing.

`atlas verify-browser` needs `playwright-core` 1.48 or newer.
