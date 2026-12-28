/**
 * #5114 round 2, real Chromium: a guard's not-found page whose root layout
 * reads a store its own loader filled (`alice`) hydrates through
 * `startClient` showing the same, with no mismatch. The root loader does not
 * run again in the browser (its data comes from the blob), so before the
 * fix, when the page sent no store state, the visitor was shown as `anon`.
 * The page is what `createHandler` really answers (`renderGuardStorePage`).
 * The store module consumes the transfer when it loads, once per document, so
 * each mode is its own test file (`guard-page-store-{string,stream}.browser.test.ts`).
 */
import { commands } from 'vitest/browser'
import { afterEach, describe, expect, it } from 'vitest'

declare module 'vitest/browser' {
  interface BrowserCommands {
    renderGuardStorePage: (
      mode: 'stream' | 'string',
      path: string,
      app?: 'store' | 'one-run',
    ) => Promise<{ status: number; body: string; steps: string[] }>
  }
}

/** Put the page's `#app` into this document and run its inline scripts in order (as a page load does). */
export async function load(body: string): Promise<HTMLElement> {
  const parsed = new DOMParser().parseFromString(body, 'text/html')
  const app = document.importNode(parsed.getElementById('app')!, true)
  const inApp = Array.from(app.querySelectorAll('script'))
  const after = Array.from(parsed.body.querySelectorAll(':scope > script'))
  document.body.appendChild(app)
  for (const old of inApp) {
    const script = document.createElement('script')
    script.textContent = old.textContent
    old.replaceWith(script)
  }
  for (const old of after) {
    const script = document.createElement('script')
    script.textContent = old.textContent
    document.body.appendChild(script)
  }
  await new Promise((r) => setTimeout(r, 0))

  return app
}

export function guardPageHydrates(mode: 'string' | 'stream'): void {
  const g = globalThis as Record<string, unknown>
  let host: HTMLElement | undefined
  let dispose: (() => void) | undefined

  afterEach(() => {
    dispose?.()
    dispose = undefined
    host?.remove()
    host = undefined
    delete g.__PYREON_TRANSFER__
    delete g.__PYREON_LOADER_DATA__
    window.history.replaceState(null, '', '/')
  })

  describe(`a guard's not-found page hydrates with the state its chain wrote (${mode}, real Chromium)`, () => {
    it('who=alice on the server, after hydration, and in the store; no mismatch, nodes adopted', async () => {
      const { status, body } = await commands.renderGuardStorePage(mode, '/s')
      expect(status).toBe(404)
      window.history.replaceState(null, '', '/s')
      host = await load(body)
      const who = host.querySelector('#who')!
      expect(who.textContent).toBe('who=alice')

      // The client entry runs now: the store module loads after the page's scripts.
      const { App, routes, useUser } = await import('./fixtures/guard-page-store-app')
      const { onHydrationMismatch } = await import('@pyreon/runtime-dom')
      const { startClient } = await import('@pyreon/server/client')
      const mismatches: unknown[] = []
      const off = onHydrationMismatch((ctx) => void mismatches.push(ctx))
      dispose = startClient({ App, routes, container: host })
      for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
      off()

      expect(mismatches).toEqual([])
      expect(host.querySelector('#who')).toBe(who)
      expect(who.textContent).toBe('who=alice')
      expect(useUser().store.name()).toBe('alice')
      expect(host.querySelector('#nf')).not.toBeNull()
    })
  })
}
