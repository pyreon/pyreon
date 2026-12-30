// @vitest-environment node
/**
 * A page in the colour mode of one visitor (a cookie that the layout reads) is
 * for that visitor only: ISR keeps no copy of it, nor of its tag that names the
 * mode. A mode that is the same for everyone does not keep a page out.
 */
import { type ComponentFn, h, useColorMode } from '@pyreon/core'
import { currentRequest } from '@pyreon/server'
import { afterEach, describe, expect, it } from 'vitest'
import { setColorMode, setSSRColorModeDefault } from '../color-mode'
import { createServer } from '../entry-server'
import { render404Page } from '../not-found'

const TAG = '<meta name="pyreon-color-mode" content="dark">'

const Shown: ComponentFn = () => h('p', null, useColorMode()())

const FromCookie: ComponentFn = () => {
  if (currentRequest()?.headers.get('cookie')?.includes('theme=dark')) setColorMode('dark')

  return h(Shown, null)
}

const server = (mode: 'string' | 'stream') =>
  createServer({
    routes: [
      { path: '/cookie', component: FromCookie },
      { path: '/same', component: Shown },
    ],
    config: { mode: 'isr', ssr: { mode }, isr: { revalidate: 60 } },
  })

async function visit(handler: ReturnType<typeof server>, path: string, cookie?: string) {
  const res = await handler(new Request(`http://x${path}`, cookie ? { headers: { cookie } } : undefined))
  const html = await res.text()

  return [html.match(/<p>([^<]*)<\/p>/)?.[1], html.includes(TAG), res.headers.get('x-isr-cache')]
}

afterEach(() => setSSRColorModeDefault('light'))

describe.each(['string', 'stream'] as const)('%s', (mode) => {
  it('a page in the mode of a cookie is not stored, whoever comes first', async () => {
    const handler = server(mode)
    for (const cookie of ['theme=dark', undefined, 'theme=dark', undefined]) {
      const isDark = cookie !== undefined
      expect(await visit(handler, '/cookie', cookie)).toEqual([isDark ? 'dark' : 'light', isDark, 'BYPASS'])
    }
  })

  it('a page that is dark for everyone is stored with its tag', async () => {
    setSSRColorModeDefault('dark')
    const handler = server(mode)
    expect((await visit(handler, '/same')).slice(0, 2)).toEqual(['dark', true])
    expect(await visit(handler, '/same')).toEqual(['dark', true, 'HIT'])
  })
})

it.each([undefined, '<html><head></head><body><!--pyreon-app--></body></html>'])(
  'the page of a `notFoundComponent` has the tag as well (template: %s)',
  async (template) => {
    expect(await render404Page(Shown, template)).not.toContain(TAG)
    setSSRColorModeDefault('dark')
    const html = await render404Page(Shown, template)
    expect(html).toContain('<p>dark</p>')
    expect(html.slice(0, html.indexOf('</head>'))).toContain(TAG)
  },
)
