/** Browser entry of `query-transfer.browser.test.ts`: hydrates the page as an app does, and reports what it saw. */
import { h } from '@pyreon/core'
import { createRouter, hydrateLoaderData, RouterProvider } from '@pyreon/router'
import { hydrateRoot, onHydrationMismatch } from '@pyreon/runtime-dom'
import { App, routes } from './transfer-app'

const g = globalThis as { __PYREON_LOADER_DATA__?: Record<string, unknown>; __PYREON_TRANSFER__?: Array<{ v: unknown }>; __probe?: unknown }
const text = () => document.getElementById('post')?.textContent
const served = document.getElementById('post')
const serverText = text()
const mismatches: string[] = []
onHydrationMismatch((ctx) => void mismatches.push(JSON.stringify(ctx)))

const router = createRouter({ routes, mode: 'history' })
if (g.__PYREON_LOADER_DATA__) hydrateLoaderData(router as never, g.__PYREON_LOADER_DATA__)
hydrateRoot(document.getElementById('app')!, h(RouterProvider, { router }, h(App, null)))

g.__probe = {
  serverText,
  hydratedText: text(),
  adopted: served !== null && document.getElementById('post') === served,
  mismatches,
  scriptsLeft: Array.from(document.scripts).filter((s) => s.textContent!.includes('__PYREON_TRANSFER__')).length,
  payloadsLeft: (g.__PYREON_TRANSFER__ ?? []).filter((e) => e.v !== undefined).length,
}
