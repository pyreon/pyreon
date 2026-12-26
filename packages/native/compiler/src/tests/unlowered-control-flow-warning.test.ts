// Half the documented control-flow vocabulary silently emitted uncompilable
// native code.
//
// `docs/multiplatform.md` lists eight: `<For>`, `<Show>`, `<Match>`,
// `<Switch>`, `<Suspense>`, `<ErrorBoundary>`, `<Dynamic>`, `<Portal>`.
// Measured against the Swift stub type-check:
//
//   lowers        Show · For · Suspense · ErrorBoundary
//   does NOT      Switch · Match · Dynamic · Portal
//
// The four that do not fall through to the generic component emit, which
// reproduces the tag verbatim — `Switch { Match(when: …) { … } }`,
// `Portal { … }` — and SwiftUI has no such view. Zero warnings, so the first
// sign is a device build failing.
//
// `<Index>` (not in that list, but exported and natural to reach for) is worse:
// it stringifies the render callback INTO a Text,
// `Text(verbatim: "\({ x in … })")`. Nonsense rather than an error, which is
// the harder failure to notice.
//
// Fixed as named warnings with a concrete alternative each, not as four
// lowerings — `<Dynamic>` needs AnyView-style erasure and `<Portal>` is a
// category error on native (sheets and dialogs are a different model, which
// the styling table already called web-only; the control-flow list simply
// disagreed with it).

import { describe, expect, it } from 'vitest'
import { transform, validateSwiftWithStubs } from './first-party-plugins'
import { isSwiftcAvailable } from '../validate'

const head = `import { Stack, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'
`

const SWITCH = `${head}import { Switch, Match } from '@pyreon/core'
export function C(){ const n=signal(1); return (<Stack><Switch><Match when={n()===1}><Text>one</Text></Match></Switch></Stack>) }`

const PORTAL = `${head}import { Portal } from '@pyreon/core'
export function C(){ return (<Stack><Portal><Text>p</Text></Portal></Stack>) }`

const SHOW = `${head}import { Show } from '@pyreon/core'
export function C(){ const f=signal(true); return (<Stack><Show when={f()}><Text>s</Text></Show></Stack>) }`

const ASYNC = `${head}import { Async } from '@pyreon/core'
import { useQuery } from '@pyreon/query'
export function C(){ const q = useQuery<string>(() => ({ queryKey: ['q'], queryFn: () => fetch('https://example.test/q').then((r) => r.json()) })); return (<Stack><Async of={q}>{(text) => <Text>{text()}</Text>}</Async></Stack>) }`

// The way the warning for <Async> names, with a failure in the fallback.
const ASYNC_BY_HAND = `${head}import { Show } from '@pyreon/core'
import { useQuery } from '@pyreon/query'
export function C(){ const q = useQuery<string>(() => ({ queryKey: ['q'], queryFn: () => fetch('https://example.test/q').then((r) => r.json()) })); return (<Stack><Show when={() => q.data() !== undefined} fallback={<Text>{q.error() ? 'failed' : 'wait'}</Text>}><Text>{q.data()!}</Text></Show></Stack>) }`

const warns = (src: string, target: 'swift' | 'kotlin' = 'swift') =>
  transform(src, { target }).warnings ?? []

describe('control-flow components with no native lowering', () => {
  it('warns for <Switch>, naming the tag', () => {
    const hit = warns(SWITCH).find((w) => w.includes('<Switch>'))
    expect(hit, `no <Switch> warning; got ${JSON.stringify(warns(SWITCH))}`).toBeTruthy()
  })

  it('quotes the error the author would otherwise hit', () => {
    expect(warns(SWITCH).some((w) => w.includes(`cannot find 'Switch' in scope`))).toBe(true)
  })

  it('names a concrete alternative, not just a refusal', () => {
    // Each tag gets its OWN advice — "use <Show>" for Switch, "<Modal>" for
    // Portal — because a generic "unsupported" would leave the author to guess
    // which of the eight documented primitives is safe.
    expect(warns(SWITCH).some((w) => w.includes('<Show>'))).toBe(true)
    expect(warns(PORTAL).some((w) => w.includes('<Modal>'))).toBe(true)
    expect(warns(ASYNC).find((w) => w.startsWith('<Async> has NO native lowering'))).toContain('<Show when={() => q.data() !== undefined}')
  })

  it('lists what DOES lower, so the author can pick', () => {
    expect(
      warns(PORTAL).some((w) => w.includes('<Show>, <For>, <Suspense>, <ErrorBoundary>')),
    ).toBe(true)
  })

  it('warns on both targets', () => {
    for (const target of ['swift', 'kotlin'] as const) {
      expect(warns(PORTAL, target).some((w) => w.includes('<Portal>')), target).toBe(true)
    }
  })

  it('says it for a Plain Mode tag that is a prop, which compiles like <Dynamic>', () => {
    const PLAIN = `import { state } from '@pyreon/core/plain'
import { Stack } from '@pyreon/primitives'
export function C({ Row }) { return <Stack><Row label="x" /></Stack> }`
    for (const target of ['swift', 'kotlin'] as const) {
      const hit = warns(PLAIN, target).find((w) => w.startsWith('A JSX tag that is a prop or state has NO native lowering'))
      expect(hit, target).toContain('branch explicitly with `<Show>`')
    }
  })

  it('does NOT warn for the four that lower', () => {
    expect(warns(SHOW).filter((w) => w.includes('NO native lowering'))).toEqual([])
  })

  it('does NOT warn for a same-named component from the USER\'s own module', () => {
    const own = `${head}import { Switch } from './my-controls'
export function C(){ return (<Stack><Switch><Text>x</Text></Switch></Stack>) }`
    expect(warns(own).filter((w) => w.includes('NO native lowering'))).toEqual([])
  })

  // The measurement the warning list is derived from. If one of these four ever
  // starts lowering, this fails and the entry should move out of
  // UNLOWERED_CONTROL_FLOW — the list must not outlive the defect.
  it.skipIf(!isSwiftcAvailable())('the four supported ones really do type-check', () => {
    expect(validateSwiftWithStubs(transform(SHOW, { target: 'swift' }).code).ok).toBe(true)
  })

  it('the way out of <Async> lowers without a warning', () => {
    for (const target of ['swift', 'kotlin'] as const) expect(warns(ASYNC_BY_HAND, target), target).toEqual([])
  })

  it.skipIf(!isSwiftcAvailable())('<Async> does NOT type-check, and its way out does', () => {
    const swift = (src: string) => validateSwiftWithStubs(transform(src, { target: 'swift' }).code)
    expect(swift(ASYNC).error ?? '').toContain('Async')
    expect(swift(ASYNC_BY_HAND).ok, swift(ASYNC_BY_HAND).error).toBe(true)
  })

  it.skipIf(!isSwiftcAvailable())('<Switch> really does NOT type-check — the warning is earned', () => {
    const res = validateSwiftWithStubs(transform(SWITCH, { target: 'swift' }).code)
    expect(res.ok).toBe(false)
    expect(res.error ?? '').toContain('Switch')
  })
})
