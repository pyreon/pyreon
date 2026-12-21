// @vitest-environment node
/**
 * #5114 round 2: store state on a guard's not-found page, through the real
 * `createHandler`, in string and stream mode. The request's stores start over
 * at the denial (`onDenial`), before the page's guards, loaders and render:
 *  - A: what the denying guard wrote never reaches the page;
 *  - B: what the page's own approved chain wrote (the root layout's loader)
 *    renders AND goes to the browser, so a hydrating client shows the same
 *    (`guard-page-store.browser.test.ts`). Before, the page sent no state and
 *    the browser showed the store's default after hydration, while the root
 *    loader did not run again (its data comes from the blob).
 */
import { createHandler } from '@pyreon/server'
import { afterEach, describe, expect, it } from 'vitest'
import { resetAllStores } from '../index'
import { App, routes } from './fixtures/guard-page-store-app'

const TEMPLATE =
  '<!DOCTYPE html><html><head><!--pyreon-head--></head>' +
  '<body><div id="app"><!--pyreon-app--></div><!--pyreon-scripts--></body></html>'

afterEach(() => resetAllStores())

/** What the browser's transfer queue holds for `store` once every transfer script ran. */
function storeStateOf(html: string): Record<string, Record<string, unknown>> {
  const self: Record<string, unknown> = {}
  const re = /<script[^>]*>([\s\S]*?)<\/script>/g
  for (let m = re.exec(html); m !== null; m = re.exec(html)) {
    // oxlint-disable-next-line no-new-func -- evaluating the page's own script, as the browser does
    if (m[1]!.includes('__PYREON_TRANSFER__')) new Function('self', 'document', m[1]!)(self, { currentScript: null })
  }
  const state: Record<string, Record<string, unknown>> = {}
  for (const entry of (self.__PYREON_TRANSFER__ as Array<{ k: string; v: Record<string, Record<string, unknown>> }>) ?? []) {
    if (entry.k === 'store') for (const id of Object.keys(entry.v)) state[id] = { ...state[id], ...entry.v[id] }
  }

  return state
}

async function render(path: string, mode: 'string' | 'stream') {
  const res = await createHandler({ App, routes, mode, template: TEMPLATE, clientEntry: false })(new Request(`http://localhost${path}`))

  return { status: res.status, html: await res.text() }
}

describe("store state on a guard's not-found page (#5114)", () => {
  for (const mode of ['string', 'stream'] as const) {
    it(`${mode} A: the denying guard's write never reaches the page or the browser`, async () => {
      const { status, html } = await render('/g', mode)
      expect(status).toBe(404)
      expect(html).toContain('id="nf"')
      expect(html).not.toContain('from-denying-guard')
      expect(html).toContain('who=alice')
      expect(storeStateOf(html)).toEqual({ 'guard-page-user': { name: 'alice', note: '' } })
    })

    it(`${mode} B: the root loader's write renders and is sent, as on an approved page`, async () => {
      const page = await render('/s', mode)
      expect(page.status).toBe(404)
      expect(page.html).toContain('who=alice')
      expect(storeStateOf(page.html)).toEqual({ 'guard-page-user': { name: 'alice', note: '' } })
      const ok = await render('/ok', mode)
      expect(storeStateOf(ok.html)).toEqual(storeStateOf(page.html))
    })
  }
})
