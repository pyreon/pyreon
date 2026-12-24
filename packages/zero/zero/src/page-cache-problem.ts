/**
 * One server has one page cache. The texts for an app that builds a second one
 * around it, whose purges would not reach the first (#5386). Free of the server
 * runtime: the build reads the entry and says the same as the server's start.
 */

/** What keeps pages already, so that no `createISRHandler` goes around it. */
export type PageKeeper = 'createServer' | 'createISRHandler'

const SEE = 'See https://pyreon.dev/docs/ssr#imperative-invalidation'

/** Why `createISRHandler` cannot go around `inner`, and what to write instead. `options`: the names of its options. */
export function secondCacheProblem(inner: PageKeeper, options: readonly string[]): string {
  if (inner === 'createISRHandler') {
    return `[Pyreon] createISRHandler is around another createISRHandler. A server has one page cache: pass all options to one of them and remove the other.\n${SEE}`
  }
  const isr = options.length > 0 ? options.map((name) => `${name}: …`).join(', ') : '…'

  return `[Pyreon] createISRHandler is around a server of createServer, which keeps the pages itself. A server has one page cache: pass the options to createServer and remove createISRHandler:

  export const server = createServer({
    // … what it passes today, and:
    config: { isr: { ${isr} } },
  })
  export default server

It keeps every page with zero({ mode: 'isr' }) in vite.config.ts, or single pages with \`export const renderMode = 'isr'\` in the route file.
The purges are on it: server.revalidateNow, server.revalidateTag and server.revalidateAll.
${SEE}`
}

/** What a `createISRHandler` says once it sees that the function it was given calls another page cache. */
export const HIDDEN_CACHE_PROBLEM = `[Pyreon] createISRHandler is around a function that calls a server with a page cache of its own. A purge of this handler does not reach that cache, which would go on serving the old page.
Fix: pass the options to createServer({ config: { isr: { … } } }) and remove createISRHandler. The purges are on the server.
To keep your function around the server: wrapServer(server, yourFunction) from @pyreon/server.
${SEE}`

/** What a `createISRHandler` says once middleware of the app ran inside a render: it cannot run it for the next visitor. */
export const HIDDEN_MIDDLEWARE_PROBLEM = `[Pyreon] Your pages are not cached: createISRHandler is around a function that calls a handler with middleware. The cache can run that middleware for the next visitor only when it knows of it.
Fix: put your function around the handler with wrapServer from @pyreon/server:

  createISRHandler(wrapServer(handler, yourFunction), options)

Your function calls the handler with the Request it was given, not with a copy.
A server of createServer keeps the pages itself: pass the options to createServer({ config: { isr: { … } } }), remove createISRHandler, and use wrapServer(server, yourFunction).
${SEE}`
