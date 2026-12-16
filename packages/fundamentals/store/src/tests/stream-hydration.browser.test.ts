/**
 * #5137 in real Chromium: a STREAMED page hydrates its stores with the state
 * the server filled, including a store first used inside a late Suspense
 * boundary.
 *
 * The page is what `createHandler({ mode: 'stream' })` really sends for
 * `fixtures/stream-store-app.ts` (rendered by bun through the
 * `renderStreamedStorePage` command). The browser part replays what a page
 * load does before the deferred client entry runs: the streamed markup is
 * parsed and every inline script runs in document order (the transfer writes,
 * the Suspense swap); THEN the store module loads and the components hydrate.
 *
 * Before the fix the stream wrote no store state, so `late` hydrated as
 * `ready: false` over server markup that says "late ready".
 */
import { commands } from 'vitest/browser'
import { afterEach, describe, expect, it } from 'vitest'

declare module 'vitest/browser' {
  interface BrowserCommands {
    renderStreamedStorePage: (mode?: 'stream' | 'string') => Promise<string[]>
    loadSlowStreamedStorePage: () => Promise<{
      probe: { atEntry: { queued: number; lateArrived: boolean }; hydrated: unknown; final: unknown }
      problems: string[]
    }>
  }
}

const g = globalThis as Record<string, unknown>
let host: HTMLElement | undefined

afterEach(() => {
  host?.remove()
  host = undefined
  delete g.__PYREON_TRANSFER__
})

/**
 * Put the streamed `#app` into this document and run its inline scripts in
 * order, each where it was parsed (scripts parsed by `DOMParser` are inert;
 * a re-created one runs when inserted).
 */
async function loadStreamedApp(chunks: string[]): Promise<HTMLElement> {
  const parsed = new DOMParser().parseFromString(chunks.join(''), 'text/html')
  const app = parsed.getElementById('app')!
  host = document.importNode(app, true)
  host.id = 'app-under-test'
  const inert = Array.from(host.querySelectorAll('script'))
  document.body.appendChild(host)
  for (const old of inert) {
    const script = document.createElement('script')
    for (const { name, value } of Array.from(old.attributes)) script.setAttribute(name, value)
    script.textContent = old.textContent
    old.replaceWith(script)
  }
  await new Promise((r) => setTimeout(r, 0))

  return host
}

describe('streamed page → store hydration in Chromium (#5137)', () => {
  it('hydrates the shell store and the late-boundary store with the server state', async () => {
    const chunks = await commands.renderStreamedStorePage('stream')
    // The late boundary arrives in a later chunk, with its own store write.
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.join('')).not.toContain('server-only-token')

    const app = await loadStreamedApp(chunks)
    // Every transfer script ran and removed itself: hydration never meets one.
    expect(app.innerHTML).not.toContain('__PYREON_TRANSFER__')
    expect(app.querySelector('#cart')!.textContent).toBe('alice has 3')
    expect(app.querySelector('#late')!.textContent).toBe('late ready')

    // The client entry runs now: the store module loads AFTER the page's scripts.
    const { CartView, LateView, useCart, useLate, useSecret } = await import('./fixtures/stream-store-app')
    const { h } = await import('@pyreon/core')
    const { hydrateRoot, onHydrationMismatch } = await import('@pyreon/runtime-dom')

    const mismatches: unknown[] = []
    const stop = onHydrationMismatch((ctx) => void mismatches.push(ctx))
    const cartHost = app.querySelector<HTMLElement>('#cart-host')!
    const lateHost = app.querySelector<HTMLElement>('#late-host')!
    const cartP = cartHost.querySelector('#cart')
    const lateP = lateHost.querySelector('#late')
    hydrateRoot(cartHost, h(CartView, null))
    hydrateRoot(lateHost, h(LateView, null))
    stop()

    expect(mismatches).toEqual([])
    expect(useCart().state).toEqual({ count: 3, owner: 'alice' })
    expect(useLate().state).toEqual({ ready: true })
    expect(useSecret().state).toEqual({ token: '' })
    // Adopted, not re-created, and still showing the server's text.
    expect(cartHost.querySelector('#cart')).toBe(cartP)
    expect(lateHost.querySelector('#late')).toBe(lateP)
    expect(cartP!.textContent).toBe('alice has 3')
    expect(lateP!.textContent).toBe('late ready')

    // Live: the hydrated bindings follow the stores.
    useCart().store.count.set(4)
    useLate().store.ready.set(false)
    expect(cartP!.textContent).toBe('alice has 4')
    expect(lateP!.textContent).toBe('late pending')
  })

  it('a real page load over a slow stream: hydrates with the shell state, then the late field patches in place', async () => {
    const { probe, problems } = await commands.loadSlowStreamedStorePage()
    // Under the strict CSP every script ran: no violation, no error.
    expect(problems).toEqual([])
    // The client entry ran after the shell's transfer script and before the
    // late boundary arrived (the stream was still open).
    expect(probe.atEntry.lateArrived).toBe(false)
    expect(probe.atEntry.queued).toBeGreaterThan(0)
    expect(probe.hydrated).toEqual({ cart: { count: 3, note: 'server-shell' }, text: '3:server-shell' })
    // The visitor set count to 99; the late script changed only `note`.
    expect(probe.final).toEqual({
      cart: { count: 99, note: 'server-late' },
      late: { ready: true },
      text: '99:server-late',
    })
  }, 30_000)
})
