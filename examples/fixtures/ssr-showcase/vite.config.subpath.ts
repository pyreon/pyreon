import pyreon from '@pyreon/vite-plugin'
import zero from '@pyreon/zero/server'
import { defineConfig } from 'vite'

// PR E — subpath build config for the e2e gate (`e2e/ssg-subpath.spec.ts`).
// Builds the same ssr-showcase app under `base: '/blog/'` so the
// playwright test can serve the prerendered output and verify subpath
// navigation works end-to-end at runtime — not just at the build-output
// string-assertion level (`verify-modes ssr-showcase × ssg-subpath`).
//
// Kept as a separate file (not flag-gated on the main config) so the
// regular dev/build/preview commands stay simple, AND so `bun run
// build:subpath` is a one-liner for local repro of the subpath shape.
//
// The base stands in Vite's own option here; `vite.config.ssr-base.ts` sets it
// with `zero({ base })`.
export default defineConfig({
  base: '/blog/',
  plugins: [
    pyreon(),
    zero({ mode: 'ssg', ssg: { paths: ['/', '/about', '/portal-probe'] } }),
  ],
  resolve: { conditions: ['bun'] },
})
