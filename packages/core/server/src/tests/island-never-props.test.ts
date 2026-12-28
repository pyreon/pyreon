// @vitest-environment node
/**
 * A `hydrate: 'never'` island writes no `data-props`: nothing in the browser
 * reads them. Its server render still gets the props it was given, children
 * included, and every other strategy still writes them.
 *
 * Runs in the node environment, where `isClient` is false, so this is the real
 * server branch of `island()`, through both render modes of `createHandler`,
 * on an ordinary page and on an islands-only page.
 */
import type { ComponentFn, Props, VNodeChild } from '@pyreon/core'
import { h } from '@pyreon/core'
import { type RouteRecord, RouterView } from '@pyreon/router'
import { createHandler } from '../handler'
import type { HydrationStrategy } from '../island'
import { island } from '../island'

const row = { name: 'Ada', note: 'only-the-server-shows-this' }

type CardProps = Props & {
  row: { name: string; note: string }
  format?: (name: string) => string
  children?: VNodeChild
}

const Card: ComponentFn<CardProps> = (props) =>
  h('article', null, props.format ? props.format(props.row.name) : props.row.name, props.children)

function card(hydrate: HydrationStrategy) {
  return island<CardProps>(async () => ({ default: Card }), { name: 'Card', hydrate })
}

function render(mode: 'string' | 'stream', page: () => VNodeChild, meta?: Record<string, unknown>) {
  const App: ComponentFn = () => h(RouterView, null)
  const Page: ComponentFn = () => h('main', null, page())
  const routes: RouteRecord[] = [
    { path: '/', component: App, ...(meta ? { meta } : {}), children: [{ path: 'page', component: Page }] },
  ]
  const handler = createHandler({ App, routes, mode, clientEntry: false })

  return handler(new Request('http://localhost/page')).then((res) => res.text())
}

/** The island's opening tag. */
const marker = (html: string) => html.match(/<pyreon-island[^>]*>/)?.[0] ?? 'no island'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

for (const env of ['development', 'production'] as const) {
  for (const mode of ['string', 'stream'] as const) {
    for (const [kind, meta] of [
      ['an ordinary page', undefined],
      ['an islands-only page', { hydrate: 'islands' }],
    ] as const) {
      describe(`${env}, ${mode} mode, ${kind}`, () => {
        test("a 'never' island renders its props and writes none of them", async () => {
          vi.stubEnv('NODE_ENV', env)
          const Never = card('never')
          const html = await render(mode, () => h(Never, { row }), meta)

          expect(html).toContain('<article>Ada</article>')
          expect(html).not.toContain(row.note)
          expect(marker(html)).toContain('data-hydrate="never"')
          expect(marker(html)).not.toContain('data-props')
        })

        test("an island inside a 'never' island never runs in the browser, so it writes none either", async () => {
          vi.stubEnv('NODE_ENV', env)
          const Never = card('never')
          const Load = card('load')
          const Visible = card('visible')
          const html = await render(
            mode,
            () => [h(Never, { row }, h(Load, { row }, h(Visible, { row }))), h(Load, { row: { ...row, note: 'beside' } })],
            meta,
          )
          const markers = html.match(/<pyreon-island[^>]*>/g)!

          expect(html).toContain('<article>Ada')
          expect(html).not.toContain(row.note)
          expect(markers.map((tag) => /data-hydrate="([a-z]+)"/.exec(tag)![1])).toEqual(['never', 'load', 'visible', 'load'])
          expect(markers.map((tag) => tag.includes('data-props'))).toEqual([false, false, false, true])
          expect(markers[3]).toContain('beside')
        })

        test('an island that hydrates still writes them', async () => {
          vi.stubEnv('NODE_ENV', env)
          const Visible = card('visible')
          const html = await render(mode, () => h(Visible, { row }), meta)

          expect(html).toContain('<article>Ada</article>')
          expect(marker(html)).toMatch(/data-component="Card" data-props="[^"]+" data-hydrate="visible"/)
          expect(marker(html)).toContain(row.note)
        })
      })
    }
  }
}

describe('development messages about props that cannot be sent', () => {
  class Money {
    amount = 5
  }

  async function messages(hydrate: HydrationStrategy) {
    vi.stubEnv('NODE_ENV', 'development')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const Island = card(hydrate)
    const html = await render('string', () =>
      h(Island, { row, format: (name: string) => name.toUpperCase(), price: new Money() }, h('b', null, 'child')),
    )
    const text = [...warn.mock.calls, ...error.mock.calls].map((call) => String(call[0]))

    return { html, about: text.filter((line) => line.includes('island "Card"')) }
  }

  test("a 'never' island uses children, functions and class instances, and there is nothing to report", async () => {
    const { html, about } = await messages('never')
    expect(html).toContain('<article>ADA<b>child</b></article>')
    expect(about).toEqual([])
  })

  test('an island that hydrates reports both', async () => {
    const { about } = await messages('load')
    expect(about.some((line) => line.includes('do not support children'))).toBe(true)
    expect(about.some((line) => line.includes('could not be serialized'))).toBe(true)
  })
})
