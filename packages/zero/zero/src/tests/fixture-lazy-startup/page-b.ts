// A route module whose TOP-LEVEL code registers process-wide state, as an
// app's layout or page does. It is loaded lazily, i.e. by the first request
// that reaches the route (see request-scoped-theme-locale.test.ts).
import { h, registerErrorHandler } from '@pyreon/core'
import { resolvedColorMode, setSSRColorModeDefault } from '../../color-mode'

const hits = ((globalThis as { __lazyStartupHits__?: string[] }).__lazyStartupHits__ ??= [])

export const off = registerErrorHandler((ctx) => {
  hits.push('b:' + ctx.component)
})

setSSRColorModeDefault('dark')

export default function Page() {
  return h('p', null, 'theme=' + resolvedColorMode())
}
