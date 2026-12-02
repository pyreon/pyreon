// ─── The default entry (servers, and any runtime or bundler not resolving `browser`) ───
// The browser entry plus the server request scoping: a `QueryClient` created
// at module scope is request-scoped on a server (#4998). Installed here, at
// load, on the classes both entries share, so a plain custom server (Node or
// Bun with `renderToString`) is protected with no extra import. Browsers
// resolve `./browser` instead and never carry it (#5019). This module has a
// side effect, so `package.json` lists it under `sideEffects`.
import { installRequestScoping } from './request-client'

installRequestScoping()

export * from './browser'
