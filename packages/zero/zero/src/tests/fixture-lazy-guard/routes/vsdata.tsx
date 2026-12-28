// search + guard: the router's prepare step imports this module for
// its validator before the guard runs, i.e. the first request loads it.
import { h, registerErrorHandler } from '@pyreon/core'
import { defineSearch } from '@pyreon/router'

const hits = ((globalThis as { __lazyGuardHits__?: string[] }).__lazyGuardHits__ ??= [])

export const off = registerErrorHandler((ctx) => {
  hits.push('vsdata:' + ctx.component)
})

export const search = defineSearch((raw: Record<string, unknown>) => ({ q: String(raw.q ?? '') }))

export const guard = () => true

export default function Page() {
  return h('p', null, 'vsdata')
}
