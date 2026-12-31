import { createHandler } from '../handler'
import { App, type Answer, ran, routes } from './guarded-route-hydration.fixture'

/** What the real handler answers for `url`: the app's HTML and its loader-data blob. */
export async function answer(url: string, mode: 'string' | 'stream'): Promise<Answer> {
  ran.length = 0
  const res = await createHandler({ App, routes, mode })(new Request(`http://localhost${url}`))
  const body = await res.text()
  const html = /<div id="app">([\s\S]*?)<\/div>\s*(?:<script|$)/.exec(body)?.[1] ?? ''
  const blob = /window\.__PYREON_LOADER_DATA__\s*=\s*(\{[\s\S]*?\})<\/script>/.exec(body)?.[1]

  return { status: res.status, html, blob: blob ? (JSON.parse(blob) as Record<string, unknown>) : undefined }
}

export const PATHS = [
  '/sync',
  '/async',
  '/deny',
  '/deny-both',
  '/deny-async',
  '/redirect',
  '/throws',
  '/never',
  '/slow-deny',
  '/validate-fails',
  '/nested/inner',
  '/loaded',
  '/account/orders',
  '/lazy',
  '/open',
]
