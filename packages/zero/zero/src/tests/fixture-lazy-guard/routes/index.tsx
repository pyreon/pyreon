// A page with a guard AND a loader: the first request runs the guard, which
// is what first imports this module.
import { h, registerErrorHandler } from '@pyreon/core'
import { resolvedTheme, setSSRThemeDefault } from '../../../theme'

const hits = ((globalThis as { __lazyGuardHits__?: string[] }).__lazyGuardHits__ ??= [])

export const offPage = registerErrorHandler((ctx) => {
  hits.push(`page:${ctx.component}`)
})

setSSRThemeDefault('dark')

export const guard = () => true
export const loader = () => ({ n: 1 })

export default function Page() {
  return h('p', null, `theme=${resolvedTheme()}`)
}
