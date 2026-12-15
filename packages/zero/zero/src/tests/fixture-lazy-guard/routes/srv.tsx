// A page with a server loader sibling and a client loader-free body.
import { h, registerErrorHandler } from '@pyreon/core'

const hits = ((globalThis as { __lazyGuardHits__?: string[] }).__lazyGuardHits__ ??= [])

export const offSrv = registerErrorHandler((ctx) => {
  hits.push(`srv:${ctx.component}`)
})

export const guard = () => true

export default function Srv() {
  return h('p', null, 'srv')
}
