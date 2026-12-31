/**
 * Real documents for `refused-document.browser.test.ts`: the dev server of the Chromium tests answers `/refused/*` with
 * them, and each page starts the app of `refused-document.app.ts`, as a page of a server does.
 */
import type { Plugin } from 'vite'

const PAGE = `<section id="page"><h1>Orders</h1>
  <a id="link" href="/refused/other?by=link">Other</a> <a id="hash" href="#end">End</a>
  <form action="/refused/other"><input name="by" value="form"><button>Send</button></form><p id="end">End</p></section>`

const BODIES: Record<string, string> = {
  '/refused/page': `<div id="app"><main><div data-pyreon-router-view>${PAGE}</div></main></div>`,
  '/refused/slowly': `<div id="app"><main><div data-pyreon-router-view>${PAGE}</div></main></div>`,
  '/refused/leaves': '<div id="app"></div>',
  '/refused/leaves-empty': '<div id="app"></div>',
  '/refused/leaves-page': `<div id="app"><main><div data-pyreon-router-view>${PAGE}</div></main></div>`,
}

export function refusedPages(): Plugin {
  return {
    name: 'refused-pages',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?', 1)[0]!
        if (!path.startsWith('/refused/')) return next()
        const body = BODIES[path]
        const app = `${body}<script>globalThis.process = { env: { NODE_ENV: 'test' } }</script><script type="module" src="/src/tests/refused-document.app.ts"></script>`
        res.setHeader('content-type', 'text/html')
        // The other document takes its time: the page that sent for it is still there when its guard has refused.
        setTimeout(
          () => res.end(`<!doctype html><title>${path}</title>${body === undefined ? '<h1 id="other">Another document</h1>' : app}`),
          body === undefined ? 200 : 0,
        )
      })
    },
  }
}
