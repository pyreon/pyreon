// Layout with a guard. Its top-level code is startup code.
import { h, registerErrorHandler } from '@pyreon/core'
import { RouterView } from '@pyreon/router'

const hits = ((globalThis as { __lazyGuardHits__?: string[] }).__lazyGuardHits__ ??= [])

export const offLayout = registerErrorHandler((ctx) => {
  hits.push(`layout:${ctx.component}`)
})

export const guard = () => true

export function layout() {
  return h('main', null, h(RouterView, null))
}
