/**
 * Automatic query data on a REAL page, in real Chromium: `createHandler`
 * renders the fixture app, the browser loads the document over HTTP under a
 * strict CSP, runs its inline scripts and hydrates with the browser build of
 * `@pyreon/query`. The server counts the fetches the browser makes.
 *
 * Bisect: without the `_consumeTransfer` call in the `QueryClient` constructor
 * the hydrated text is `pending` and `/fresh` fetches once.
 */
import { commands } from 'vitest/browser'
import { describe, expect, it } from 'vitest'

declare module 'vitest/browser' {
  interface BrowserCommands {
    loadTransferPage: (path: string) => Promise<{ probe: Record<string, unknown>; fetches: number; finalText: string; problems: string[] }>
  }
}

const SERVER_TEXT = 'Hello </script><b>world</b> (server)'

describe('a server-rendered page with a query, in Chromium', () => {
  it.each(['/fresh', '/fresh?mode=stream', '/late?mode=stream'])(
    '%s: hydrates with the server\'s data and fetches nothing',
    async (path) => {
      const { probe, fetches, finalText, problems } = await commands.loadTransferPage(path)
      expect(problems).toEqual([])
      expect(probe).toEqual({
        serverText: SERVER_TEXT,
        hydratedText: SERVER_TEXT,
        adopted: true,
        mismatches: [],
        scriptsLeft: 0,
        payloadsLeft: 0,
      })
      expect(fetches).toBe(0)
      expect(finalText).toBe(SERVER_TEXT)
    },
    30_000,
  )

  it('/stale: hydrates with the server\'s data, then fetches once, as `staleTime` says', async () => {
    const { probe, fetches, finalText, problems } = await commands.loadTransferPage('/stale')
    expect(problems).toEqual([])
    expect(probe).toMatchObject({ hydratedText: SERVER_TEXT, adopted: true, mismatches: [] })
    expect(fetches).toBe(1)
    expect(finalText).toBe('Hello (browser)')
  }, 30_000)
})
