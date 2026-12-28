import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import pyreon from '../index'
import {
  type CollapseResolver,
  createCollapseResolver,
  DEFAULT_COLLAPSE_CONFIG,
  deriveCollapse,
} from '../rocketstyle-collapse'

// Layer 3: the build-time resolver SSR-renders the REAL
// @pyreon/ui-components Button (light + dark) through a programmatic
// Vite SSR bound to examples/ui-showcase's own config, and derives
// resolved classes + styler rule text + a class-stripped template.
// Byte-for-byte parity vs the actual runtime-mounted class is asserted
// at the e2e layer (Phase 4); here we prove the resolver mechanism end
// to end against the real component (no mocks).

function repoRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url))
  for (let i = 0; i < 12; i++) {
    if (existsSync(join(dir, 'examples', 'ui-showcase', 'package.json'))) return dir
    const parent = resolve(dir, '..')
    if (parent === dir) break
    dir = parent
  }
  throw new Error('repo root with examples/ui-showcase not found')
}
const UI_SHOWCASE = join(repoRoot(), 'examples', 'ui-showcase')

describe('deriveCollapse (pure extraction)', () => {
  it('strips the root class, keeps inner markup, derives both classes', () => {
    const light = '<button class="A B" data-x="1"><span class="inner">Save</span></button>'
    const dark = '<button class="C D" data-x="1"><span class="inner">Save</span></button>'
    const r = deriveCollapse(light, dark, ['.A{}', '.C{}'])
    expect(r).not.toBeNull()
    expect(r?.templateHtml).toBe('<button data-x="1"><span class="inner">Save</span></button>')
    expect(r?.lightClass).toBe('A B')
    expect(r?.darkClass).toBe('C D')
    expect(r?.key).toMatch(/^[0-9a-z]+$/)
  })

  it('bails (null) when light/dark markup diverges structurally', () => {
    expect(
      deriveCollapse('<button class="A">x</button>', '<button class="B"><i>x</i></button>', []),
    ).toBeNull()
  })

  it('bails (null) when the root has no class', () => {
    expect(deriveCollapse('<button>x</button>', '<button>x</button>', [])).toBeNull()
  })

  it('light===dark class is valid (mode-invariant component) — NOT a bail', () => {
    const r = deriveCollapse('<button class="same">x</button>', '<button class="same">x</button>', [
      '.same{}',
    ])
    expect(r).not.toBeNull()
    expect(r?.lightClass).toBe('same')
    expect(r?.darkClass).toBe('same')
  })
})

describe('createCollapseResolver — real @pyreon/ui-components Button via Vite SSR', () => {
  let resolver: CollapseResolver
  beforeAll(async () => {
    resolver = await createCollapseResolver(UI_SHOWCASE)
  }, 60_000)
  afterAll(async () => {
    await resolver?.dispose()
  })

  it('resolves a single-root <button> template + non-empty classes + rules', async () => {
    const r = await resolver.resolve({
      component: { name: 'Button', source: '@pyreon/ui-components' },
      props: { state: 'primary', size: 'medium' },
      childrenText: 'Save',
      config: DEFAULT_COLLAPSE_CONFIG,
    })
    expect(r).not.toBeNull()
    if (!r) return
    expect(r.templateHtml.startsWith('<button')).toBe(true)
    expect(r.templateHtml).toContain('Save')
    // root class stripped (applied reactively); inner span class stays baked
    expect(/^<button[^>]*\sclass=/.test(r.templateHtml)).toBe(false)
    expect(r.lightClass.length).toBeGreaterThan(0)
    expect(r.darkClass.length).toBeGreaterThan(0)
    expect(r.rules.length).toBeGreaterThan(0)
    const joined = r.rules.join('')
    // The resolved root classes exist in the captured rule text.
    for (const cls of r.lightClass.split(/\s+/)) expect(joined).toContain(cls)
    for (const cls of r.darkClass.split(/\s+/)) expect(joined).toContain(cls)
  }, 60_000)

  it('bakes a static-element-child subtree into the template via childTree (buildChildVNodes)', async () => {
    // Element-child collapse: the resolver rebuilds the REAL child VNodes
    // from `childTree` via `h()` and SSR-renders them INTO the baked
    // template (no new runtime helper — the cloned `_tpl` already carries
    // the children). `childrenText` is the cache discriminator only.
    const r = await resolver.resolve({
      component: { name: 'Button', source: '@pyreon/ui-components' },
      props: { state: 'primary', size: 'medium' },
      childrenText: 'span|class=ico>Save',
      childTree: [{ tag: 'span', props: { class: 'ico' }, children: ['Save'] }],
      config: DEFAULT_COLLAPSE_CONFIG,
    })
    expect(r).not.toBeNull()
    if (!r) return
    // The child <span> was REBUILT and BAKED — not flattened to text, not
    // dropped. This is the only proof that `buildChildVNodes` actually runs.
    expect(r.templateHtml).toContain('<span')
    expect(r.templateHtml).toContain('class="ico"')
    expect(r.templateHtml).toContain('Save')
    // The span sits INSIDE the stripped-root <button> (subtree baked whole).
    expect(r.templateHtml.startsWith('<button')).toBe(true)
    expect(/^<button[^>]*\sclass=/.test(r.templateHtml)).toBe(false)
    expect(r.lightClass.length).toBeGreaterThan(0)
    expect(r.darkClass.length).toBeGreaterThan(0)
  }, 60_000)

  it('bakes a MIXED text+element child subtree (Paragraph-shape: "Press <kbd>Enter</kbd>")', async () => {
    // The real-corpus element-child shape: a text node + an element
    // sibling. `buildChildVNodes` must emit BOTH (string passthrough +
    // h(kbd, …)) in order, and the SSR render must preserve the order +
    // the surrounding whitespace baked by the compiler's cleanJsxText.
    const r = await resolver.resolve({
      component: { name: 'Button', source: '@pyreon/ui-components' },
      props: { state: 'primary', size: 'medium' },
      childrenText: 'Press |kbd>Enter| now',
      childTree: ['Press ', { tag: 'kbd', props: {}, children: ['Enter'] }, ' now'],
      config: DEFAULT_COLLAPSE_CONFIG,
    })
    expect(r).not.toBeNull()
    if (!r) return
    expect(r.templateHtml).toContain('<kbd')
    expect(r.templateHtml).toContain('Enter')
    // Text siblings + their order survive (the element sits between them).
    const kbdIdx = r.templateHtml.indexOf('<kbd')
    expect(r.templateHtml.slice(0, kbdIdx)).toContain('Press')
    expect(r.templateHtml.indexOf('now')).toBeGreaterThan(kbdIdx)
  }, 60_000)

  it('distinct childTree ⇒ distinct baked template (no cross-subtree cache collision)', async () => {
    const base = {
      component: { name: 'Button', source: '@pyreon/ui-components' } as const,
      props: { state: 'primary', size: 'medium' },
      config: DEFAULT_COLLAPSE_CONFIG,
    }
    const a = await resolver.resolve({
      ...base,
      childrenText: 'span>A',
      childTree: [{ tag: 'span', props: {}, children: ['A'] }],
    })
    const b = await resolver.resolve({
      ...base,
      childrenText: 'span>B',
      childTree: [{ tag: 'span', props: {}, children: ['B'] }],
    })
    expect(a).not.toBeNull()
    expect(b).not.toBeNull()
    expect(a?.templateHtml).toContain('>A<')
    expect(b?.templateHtml).toContain('>B<')
    expect(a?.templateHtml).not.toBe(b?.templateHtml)
  }, 60_000)

  it('is deterministic — same input ⇒ identical result (cached, no drift)', async () => {
    const input = {
      component: { name: 'Button', source: '@pyreon/ui-components' },
      props: { state: 'secondary', size: 'small' },
      childrenText: 'Go',
      config: DEFAULT_COLLAPSE_CONFIG,
    }
    const a = await resolver.resolve(input)
    const b = await resolver.resolve(input)
    expect(a).not.toBeNull()
    expect(a).toEqual(b)
  }, 60_000)

  it('returns null (graceful bail) for a non-existent component export', async () => {
    const r = await resolver.resolve({
      component: { name: 'NotARealExport', source: '@pyreon/ui-components' },
      props: { state: 'primary' },
      childrenText: 'x',
      config: DEFAULT_COLLAPSE_CONFIG,
    })
    expect(r).toBeNull()
    // A per-site bail is NOT a capability failure — no build warning.
    expect(resolver.unavailable()).toBeNull()
  }, 60_000)
})

describe('createCollapseResolver — capability missing from the app root', () => {
  // An app root from which `@pyreon/runtime-server` does not resolve: every
  // site would bail, and before `unavailable()` that was indistinguishable
  // from "no site was eligible" — an opted-in collapse silently no-op'd.
  let root: string
  let resolver: CollapseResolver
  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'pyreon-collapse-nors-'))
    writeFileSync(join(root, 'package.json'), '{"name":"nors","type":"module"}')
    resolver = await createCollapseResolver(root)
  }, 60_000)
  afterAll(async () => {
    await resolver?.dispose()
    rmSync(root, { recursive: true, force: true })
  })

  it('bails every site AND reports why', async () => {
    const r = await resolver.resolve({
      component: { name: 'Button', source: '@pyreon/ui-components' },
      props: { state: 'primary' },
      childrenText: 'x',
      config: DEFAULT_COLLAPSE_CONFIG,
    })
    expect(r).toBeNull()
    const why = resolver.unavailable()
    expect(why).toContain('[Pyreon] collapse is OFF')
    expect(why).toContain('@pyreon/runtime-server')
  }, 60_000)
})

describe('end-to-end pipeline — real Button through resolver → scanner → compiler', () => {
  let resolver: CollapseResolver
  beforeAll(async () => {
    resolver = await createCollapseResolver(UI_SHOWCASE)
  }, 60_000)
  afterAll(async () => {
    await resolver?.dispose()
  })

  it('the emitted _rsCollapse embeds the REAL SSR-resolved class + template byte-for-byte', async () => {
    const { transformJSX, scanCollapsibleSites, rocketstyleCollapseKey } =
      await import('@pyreon/compiler')
    const src = `
import { Button } from '@pyreon/ui-components'
export const Save = () => <Button state="primary" size="medium">Save</Button>`

    // 1. plugin scan finds the site (same key the compiler will look up)
    const sites = scanCollapsibleSites(src, 'Save.tsx', new Set(['@pyreon/ui-components']))
    expect(sites).toHaveLength(1)
    const site = sites[0]!
    expect(site.key).toBe(rocketstyleCollapseKey(site.componentName, site.props, site.childrenText))

    // 2. resolver SSR-renders the REAL component (light + dark)
    const resolved = await resolver.resolve({
      component: { name: site.importedName, source: site.source },
      props: site.props,
      childrenText: site.childrenText,
      config: DEFAULT_COLLAPSE_CONFIG,
    })
    expect(resolved).not.toBeNull()
    if (!resolved) return

    // 3. compiler emits the collapse from the resolver's real data
    const { code } = transformJSX(src, 'Save.tsx', {
      collapseRocketstyle: {
        candidates: new Set([site.componentName]),
        sites: new Map([
          [
            site.key,
            {
              templateHtml: resolved.templateHtml,
              lightClass: resolved.lightClass,
              darkClass: resolved.darkClass,
              rules: resolved.rules,
              ruleKey: resolved.key,
            },
          ],
        ]),
        modeContext: { name: 'context', source: '@pyreon/ui-core' },
      },
    })

    // The collapsed call carries the REAL resolved class strings + the
    // real class-stripped template — byte-for-byte, no reimplementation.
    expect(code).toContain(`${JSON.stringify(resolved.templateHtml)}`)
    expect(code).toContain(`${JSON.stringify(resolved.lightClass)}`)
    expect(code).toContain(`${JSON.stringify(resolved.darkClass)}`)
    expect(code).toContain('__rsCollapse(')
    expect(code).toContain('() => __pyrCtx(__pyrUi)().mode === "dark"')
    // once-per-module idempotent rule injection with the resolver's rules
    expect(code).toContain('__rsSheet.injectRules(')
    expect(code).toContain(JSON.stringify(resolved.rules))
    // the 5-layer <Button> wrapper mount is gone from the client graph
    expect(code).not.toContain('<Button')
  }, 60_000)
})

// Audit #7 + #8 regression: serializing the resolver chain (#7) +
// resetting the styler's SSR rule-capture buffer between render pairs
// (#8). The two are entangled — without (#8) every site's captured
// `rules[]` includes prior sites' rules → unique FNV keys → cross-site
// `injectedBundles` dedup silently breaks. Without (#7) parallel
// `resolve()` calls interleave renderToString invocations against the
// SAME singleton sheet → rules from BOTH sites land in BOTH captures.
// Combined: each render-pair sees a fresh buffer + strict FIFO ordering.
//
// Important constraint discovered during implementation: cache layers
// ABOVE the styler sheet (styled.tsx `classCache`/`elClassCache` keyed
// by `$rocketstyle`/`$rocketstate` object identities, and rocketstyle's
// `_rsMemo`) survive between resolves within a single nested-Vite-SSR
// lifetime. A second resolve sharing dimension props with a prior resolve
// hits the styled-component cache → returns the same className without
// re-invoking `sheet.insert()` → the freshly-reset buffer stays empty for
// that className. To get a meaningful per-site rule capture under the
// per-buffer-reset fix, each spec below uses UNIQUE dimension combinations
// (state × size × variant) that no other test reuses, ensuring the
// `$rocketstyle` identity is fresh per call → classCache miss →
// `sheet.insert()` fires → rules land in the just-reset buffer.
describe('audit #7+#8: resolver serialization + per-site buffer isolation', () => {
  // Each test creates its OWN resolver (fresh nested Vite SSR server with
  // fresh styler sheet / styled.tsx classCache / rocketstyle _rsMemo) so
  // the resolves within ONE spec aren't polluted by caches warmed up in
  // prior specs. The structural property we're testing (per-resolve buffer
  // isolation) is only observable when each render genuinely fires
  // `sheet.insert()` — which requires cache misses across all layers, and
  // that requires resolver-level isolation per test, not just unique
  // dimension combos (which would also work but is brittle to add-a-test
  // changes elsewhere in the file).
  let resolver: CollapseResolver
  beforeEach(async () => {
    resolver = await createCollapseResolver(UI_SHOWCASE)
  }, 60_000)
  afterEach(async () => {
    await resolver?.dispose()
  })

  // Sheet identity verification — drive two resolves with FRESH dimension
  // combinations against this describe block's dedicated resolver, and
  // confirm that the singleton sheet survives between resolves AND the
  // reset+capture round-trip targets the SAME instance. If `ssrLoadModule`
  // returned a fresh module per load, BOTH resolves' captured rules would
  // start from an empty buffer with no carry-over (which they do here),
  // BUT also the post-reset state would be invisible to the next render
  // (which it isn't — proven by `b.rules.length > 0` after a's render +
  // b's reset). This proof is load-bearing for the whole fix's correctness.
  it('sheet identity is stable across consecutive resolves (reset reaches the same instance)', async () => {
    // Both inputs use UNIQUE dimension tuples (state × size × variant)
    // not reused by any other describe block — guarantees classCache miss
    // on both renders, so each render fires sheet.insert() and the
    // reset+capture round-trip is observable.
    const inputA = {
      component: { name: 'Button', source: '@pyreon/ui-components' } as const,
      props: { state: 'danger', size: 'small', variant: 'outline' },
      childrenText: 'A',
      config: DEFAULT_COLLAPSE_CONFIG,
    }
    const inputB = {
      component: { name: 'Button', source: '@pyreon/ui-components' } as const,
      props: { state: 'success', size: 'large', variant: 'subtle' },
      childrenText: 'B',
      config: DEFAULT_COLLAPSE_CONFIG,
    }
    const a = await resolver.resolve(inputA)
    const b = await resolver.resolve(inputB)
    expect(a).not.toBeNull()
    expect(b).not.toBeNull()
    if (!a || !b) return
    // Both sites resolved successfully. Each `rules[]` is non-empty
    // (proves the sheet was populated during EACH render pair — which
    // could ONLY happen if the singleton survived between resolves AND
    // the buffer was reset before each capture; a fresh per-load sheet
    // would not retain rules at all, and an un-reset shared sheet
    // would make B's slice strictly larger than A's).
    expect(a.rules.length).toBeGreaterThan(0)
    expect(b.rules.length).toBeGreaterThan(0)
    // The keys differ — distinct prop sets produce distinct rule
    // bundles. With the resetSSRBuffer call working, each capture is
    // SCOPED to its own resolve, so the FNV-over-rules hash is
    // determined ONLY by that site's content — not the cumulative
    // history of all prior captures.
    expect(a.key).not.toBe(b.key)
  }, 60_000)

  // SPEC A — closes #8 ssrBuffer accumulation.
  // Resolve 3 distinct sites SEQUENTIALLY. With the fix, B's captured
  // rules do NOT include A's rules and C's do NOT include A's or B's
  // (each render-pair starts from an empty buffer). Without the fix,
  // B is the strict superset of A and C is the strict superset of A+B,
  // so the "in A not in B" delta collapses to 0 (broken-buffer signature).
  it('SPEC A (sequential): each resolve captures ONLY its own rules (no buffer accumulation)', async () => {
    const baseConfig = DEFAULT_COLLAPSE_CONFIG
    // Three sites with UNIQUE dimension tuples not shared with the sheet-
    // identity test above OR with any other describe block. Each render
    // produces a fresh `$rocketstyle` identity → classCache miss →
    // sheet.insert() fires → the just-reset buffer captures that site's
    // rules. (Reusing a tuple from the sheet-identity test would cache-
    // hit, returning className with NO insert, leaving rules empty.)
    const siteA = await resolver.resolve({
      component: { name: 'Button', source: '@pyreon/ui-components' },
      props: { state: 'danger', size: 'medium', variant: 'ghost' },
      childrenText: 'AAA',
      config: baseConfig,
    })
    const siteB = await resolver.resolve({
      component: { name: 'Button', source: '@pyreon/ui-components' },
      props: { state: 'success', size: 'small', variant: 'link' },
      childrenText: 'BBB',
      config: baseConfig,
    })
    const siteC = await resolver.resolve({
      component: { name: 'Button', source: '@pyreon/ui-components' },
      props: { state: 'primary', size: 'large', variant: 'outline' },
      childrenText: 'CCC',
      config: baseConfig,
    })
    expect(siteA).not.toBeNull()
    expect(siteB).not.toBeNull()
    expect(siteC).not.toBeNull()
    if (!siteA || !siteB || !siteC) return

    // Each site's `rules[]` is non-empty — the reset+render+capture
    // round-trip worked (the classCache-miss path went through
    // `sheet.insert()` and the buffer captured something).
    expect(siteA.rules.length).toBeGreaterThan(0)
    expect(siteB.rules.length).toBeGreaterThan(0)
    expect(siteC.rules.length).toBeGreaterThan(0)

    // The CONTRACT (bisect-load-bearing): under accumulation, B's set
    // strictly contains A's and C's contains A∪B. So `A \ B` would be
    // empty (every A-rule is also in B). With the reset call working,
    // A has rules B doesn't have (and vice-versa) because each capture
    // is scoped to its own render.
    const setA = new Set(siteA.rules)
    const setB = new Set(siteB.rules)
    const setC = new Set(siteC.rules)

    // Symmetric "exclusive" deltas — neither set must be a subset of
    // the other. Under buffer accumulation (no reset call), B = A ∪ B'
    // and C = A ∪ B ∪ C', so `A \ B === ∅` and `A \ C === ∅`.
    const ruleInAnotInB = [...setA].filter((r) => !setB.has(r))
    const ruleInBnotInA = [...setB].filter((r) => !setA.has(r))
    expect(ruleInAnotInB.length).toBeGreaterThan(0)
    expect(ruleInBnotInA.length).toBeGreaterThan(0)

    // Same against C: C must not be the union of all prior captures.
    const ruleInAnotInC = [...setA].filter((r) => !setC.has(r))
    const ruleInBnotInC = [...setB].filter((r) => !setC.has(r))
    expect(ruleInAnotInC.length).toBeGreaterThan(0)
    expect(ruleInBnotInC.length).toBeGreaterThan(0)

    // FNV keys are derived from `rules.join('\u0000')` — if accumulation
    // were broken, B's key would be hash(A ∪ B') ≠ A's key but ALSO
    // ≠ what an isolated B-capture would produce. Under the fix, each
    // key is a function of THAT site's rules only, so they remain
    // pairwise distinct (the three sites are genuinely distinct).
    expect(siteA.key).not.toBe(siteB.key)
    expect(siteB.key).not.toBe(siteC.key)
    expect(siteA.key).not.toBe(siteC.key)
  }, 90_000)

  // SPEC B — closes #7 cross-contamination under concurrent resolve.
  // Two `resolve()` calls fired via `Promise.all` must each observe ONLY
  // their own captured rules. Without chain serialization, both
  // renderToString runs interleave against the singleton sheet and BOTH
  // captures see the union of BOTH sites' rules (and very likely produce
  // IDENTICAL `key` values because both reads of `getStyleRules()` hit
  // the same merged buffer at the same moment).
  it('SPEC B (concurrent): parallel resolves do not interleave rule captures', async () => {
    // Two sites with UNIQUE dimension tuples not used in any other test
    // in this file — fresh `$rocketstyle` identities, so the classCache
    // can't short-circuit either render to "return cached className with
    // no insert", which would mask the concurrency bug behind empty
    // captures.
    const inputA = {
      component: { name: 'Button', source: '@pyreon/ui-components' } as const,
      props: { state: 'success', size: 'medium', variant: 'ghost' },
      childrenText: 'ConcurrentA',
      config: DEFAULT_COLLAPSE_CONFIG,
    }
    const inputB = {
      component: { name: 'Button', source: '@pyreon/ui-components' } as const,
      props: { state: 'danger', size: 'large', variant: 'subtle' },
      childrenText: 'ConcurrentB',
      config: DEFAULT_COLLAPSE_CONFIG,
    }
    const [a, b] = await Promise.all([resolver.resolve(inputA), resolver.resolve(inputB)])
    expect(a).not.toBeNull()
    expect(b).not.toBeNull()
    if (!a || !b) return

    // Both rule-sets must be non-empty (proves the serialized chain
    // executed each render under a fresh buffer with no interleaving).
    expect(a.rules.length).toBeGreaterThan(0)
    expect(b.rules.length).toBeGreaterThan(0)

    // Distinct prop combinations must produce distinct keys when the
    // chain serializes correctly. If both were captured from the same
    // interleaved merged buffer, both keys would match (identical rule
    // snapshots taken at the same moment of the unified buffer). The
    // keys diverging is the strongest single-bit signal of isolation.
    expect(a.key).not.toBe(b.key)

    // Cross-pollution guard, same shape as SPEC A: neither set may be
    // a strict superset of the other. Under interleaved capture both
    // sets are IDENTICAL (both reads see the merged buffer) — both
    // "exclusive" deltas would be empty.
    const setA = new Set(a.rules)
    const setB = new Set(b.rules)
    const ruleInAnotInB = [...setA].filter((r) => !setB.has(r))
    const ruleInBnotInA = [...setB].filter((r) => !setA.has(r))
    expect(ruleInAnotInB.length).toBeGreaterThan(0)
    expect(ruleInBnotInA.length).toBeGreaterThan(0)
  }, 90_000)
})

// Layer 5: drive the collapse path through the REAL `pyreon()` plugin
// hooks (config → transform → closeBundle), exercising the lazy resolver
// init + the transform-hook collapse branch + dispose end-to-end. This is
// the only test that runs `createCollapseResolver` *through the plugin*
// rather than directly — closes the index.ts collapse-wiring coverage gap.
describe('pyreon({ collapse }) plugin — transform hook drives the collapse', () => {
  type Ctx = {
    warn: (msg: string) => void
    info: (msg: string) => void
    resolve: (id: string, importer?: string, opts?: { skipSelf: boolean }) => Promise<null>
  }
  const ctx: Ctx = { warn: () => {}, info: () => {}, resolve: async () => null }
  const ID = join(UI_SHOWCASE, 'src', 'CollapseProbe.tsx')
  const SRC = `
import { Button } from '@pyreon/ui-components'
export const Save = () => <Button state="primary" size="medium">Save</Button>`

  type Plugin = ReturnType<typeof pyreon>
  function configure(plugin: Plugin): void {
    ;(plugin.config as unknown as (u: Record<string, unknown>, e: { command: string }) => void)(
      { root: UI_SHOWCASE },
      { command: 'build' },
    )
  }
  async function transform(
    plugin: Plugin,
    code: string,
    id: string,
    ssr: boolean,
  ): Promise<{ code: string } | undefined> {
    const hook = plugin.transform as (
      this: Ctx,
      c: string,
      i: string,
      o?: { ssr?: boolean },
    ) => Promise<{ code: string } | undefined>
    return hook.call(ctx, code, id, { ssr })
  }

  it('collapse:true → transform emits __rsCollapse for a literal-prop Button (client graph)', async () => {
    const plugin = pyreon({ collapse: true })
    configure(plugin)
    const out = await transform(plugin, SRC, ID, false)
    expect(out?.code).toContain('__rsCollapse(')
    expect(out?.code).toContain('__rsSheet.injectRules(')
    expect(out?.code).not.toContain('<Button')
    // SSR graph keeps the real mount (no collapse) — the !isSsr guard
    const ssrOut = await transform(plugin, SRC, ID, true)
    expect(ssrOut?.code).not.toContain('__rsCollapse(')
    // dispose the one programmatic Vite SSR server the resolver holds
    await (plugin.closeBundle as unknown as () => Promise<void>)()
  }, 90_000)

  it('collapse component filter excluding the component → no collapse (cheap, no resolver boot)', async () => {
    const plugin = pyreon({ collapse: { components: ['NotARealComponent'] } })
    configure(plugin)
    const out = await transform(plugin, SRC, ID, false)
    expect(out?.code).not.toContain('__rsCollapse(')
    // closeBundle is a no-op when the resolver was never created
    await (plugin.closeBundle as unknown as () => Promise<void>)()
  }, 30_000)

  it('collapse:true but no collapsible site in the file → resolver not booted', async () => {
    const plugin = pyreon({ collapse: true })
    configure(plugin)
    const plain = `export const X = () => <div class="x">hi</div>`
    const out = await transform(plugin, plain, ID, false)
    expect(out?.code).not.toContain('__rsCollapse(')
    await (plugin.closeBundle as unknown as () => Promise<void>)()
  }, 30_000)
})

// Layer 5: drive the WHOLE collapse path through the real `pyreon()`
// plugin — `config` (projectRoot) → `transform` (scan → lazy
// `ensureCollapseResolver` → real Vite-SSR resolve → thread
// `collapseRocketstyle` into the compiler) → `closeBundle` (dispose the
// one programmatic SSR server). This is the only test that exercises
// the plugin's transform-hook collapse wiring + lifecycle end to end.
describe('pyreon({ collapse }) — plugin transform/closeBundle wiring', () => {
  const COLLAPSIBLE = `
import { Button } from '@pyreon/ui-components'
export const Save = () => <Button state="primary" size="medium">Save</Button>`
  const PLAIN = `export const Hi = () => <div class="x">hi</div>`
  const ID = join(UI_SHOWCASE, 'src', 'Save.tsx')

  // Minimal Rollup/Vite transform-hook context. `resolve` returns null
  // (no cross-module signal resolution needed for these specs); `warn`
  // collects compiler/plugin warnings without failing the run.
  function ctx() {
    return { warn: () => {}, resolve: async () => null }
  }
  function callConfig(p: ReturnType<typeof pyreon>, root: string) {
    ;(p.config as unknown as (u: unknown, e: unknown) => unknown)({ root }, { command: 'build' })
  }
  function callTransform(p: ReturnType<typeof pyreon>, code: string, id: string, ssr: boolean) {
    return (
      p.transform as unknown as (
        this: unknown,
        c: string,
        i: string,
        o: { ssr: boolean },
      ) => Promise<{ code: string } | undefined>
    ).call(ctx(), code, id, { ssr })
  }

  it('collapse:true — transform emits __rsCollapse for a literal-prop site (client graph), bails on the SSR graph, and closeBundle disposes the resolver', async () => {
    const plugin = pyreon({ collapse: true })
    callConfig(plugin, UI_SHOWCASE)

    // CLIENT graph (ssr:false) → real resolver spins up, site collapses.
    const client = await callTransform(plugin, COLLAPSIBLE, ID, false)
    expect(client?.code).toContain('__rsCollapse(')
    expect(client?.code).toContain('__rsSheet.injectRules(')
    expect(client?.code).not.toContain('<Button')

    // SSR graph (ssr:true) → never collapse (renderToString needs the
    // real VNode tree; the resolver itself SSR-renders).
    const ssr = await callTransform(plugin, COLLAPSIBLE, ID, true)
    expect(ssr?.code ?? '').not.toContain('__rsCollapse(')

    // A file with no collapsible site → scan is empty, resolver path
    // is skipped entirely (no second SSR boot).
    const plain = await callTransform(plugin, PLAIN, ID, false)
    expect(plain?.code ?? '').not.toContain('__rsCollapse(')

    // Lifecycle: closeBundle tears down the one programmatic SSR server.
    await (plugin.closeBundle as unknown as () => Promise<void>).call({})
    // Idempotent — second close is a no-op (resolver already null).
    await (plugin.closeBundle as unknown as () => Promise<void>).call({})
  }, 90_000)

  it('a build that starts while the one before it still closes gets a resolver of its own', async () => {
    const plugin = pyreon({ collapse: true })
    callConfig(plugin, UI_SHOWCASE)
    const close = () => (plugin.closeBundle as unknown as () => Promise<void>).call({})
    expect((await callTransform(plugin, COLLAPSIBLE, ID, false))?.code).toContain('__rsCollapse(')

    // `vite build --watch`: before Vite 8.4.5 nobody waits for `closeBundle`.
    const closing = close()
    const next = await callTransform(plugin, COLLAPSIBLE, ID, false)
    await closing
    expect(next?.code).toContain('__rsCollapse(')
    await close()
  }, 90_000)

  it('collapse.components filter — a non-matching component name bails before the resolver ever boots', async () => {
    // No SSR server is created: the scanned site is filtered out by the
    // component allow-list before `ensureCollapseResolver()` is reached.
    const plugin = pyreon({ collapse: { components: ['NotARealComponent'] } })
    callConfig(plugin, UI_SHOWCASE)
    const out = await callTransform(plugin, COLLAPSIBLE, ID, false)
    expect(out?.code ?? '').not.toContain('__rsCollapse(')
    // closeBundle with no resolver created → the `if (collapseResolver)`
    // guard is false (cheap path, no dispose).
    await (plugin.closeBundle as unknown as () => Promise<void>).call({})
  }, 30_000)

  it('collapse off (default) — transform never touches the collapse path', async () => {
    const plugin = pyreon()
    callConfig(plugin, UI_SHOWCASE)
    const out = await callTransform(plugin, COLLAPSIBLE, ID, false)
    expect(out?.code ?? '').not.toContain('__rsCollapse(')
    await (plugin.closeBundle as unknown as () => Promise<void>).call({})
  }, 30_000)
})
