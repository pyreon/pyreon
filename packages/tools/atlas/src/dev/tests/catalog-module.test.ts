/**
 * The derived catalog module.
 *
 * This is Atlas's thesis made executable — the catalog is DERIVED from source
 * rather than authored as stories — so the failure modes worth testing are the
 * ones that would silently drop or corrupt an entry.
 */
import { describe, expect, it } from 'vitest'
import type { ComponentIntelligence } from '../../core'
import {
  generateCatalogModule,
  groupFor,
  isEditableControl,
  slugify,
  toWorkbenchControl,
  uniqueIds,
} from '../catalog-module'

const ci = (over: Partial<ComponentIntelligence> = {}): ComponentIntelligence => ({
  name: 'Button',
  controls: [],
  axes: [],
  scenarios: [],
  tags: [],
  ...over,
})

describe('ids', () => {
  it('slugifies a PascalCase name for the URL and the DOM', () => {
    expect(slugify('DangerZone')).toBe('danger-zone')
    expect(slugify('Button')).toBe('button')
  })

  it('never yields an empty id', () => {
    expect(slugify('***')).toBe('component')
  })

  it('SUFFIXES a collision rather than dropping one entry', () => {
    // Two components legitimately share a name across directories. Last-one-wins
    // would silently hide one — the exact failure this tool exists to prevent.
    expect(uniqueIds(['Button', 'Button', 'Badge'])).toEqual(['button', 'button-2', 'badge'])
  })
})

describe('grouping', () => {
  it('files a component under its directory', () => {
    expect(groupFor('/p/src/forms/Button.tsx', '/p/src')).toBe('Forms')
  })

  it('falls back to a single group at the scan root', () => {
    expect(groupFor('/p/src/Button.tsx', '/p/src')).toBe('Components')
  })
})

describe('controls', () => {
  it('maps a union to an enum carrying its real options', () => {
    const control = toWorkbenchControl({
      name: 'variant',
      kind: 'select',
      options: ['solid', 'soft'],
      reactive: false,
      required: false,
    })
    expect(control).toMatchObject({ type: 'enum', options: ['solid', 'soft'], default: 'solid' })
  })

  it('fabricates NO default for a prop whose type the scan could not read', () => {
    // `value?: string | string[]` handed `''` made TagsInput controlled with a
    // string where it expects an array — an empty 36px box on the canvas.
    const unknown = toWorkbenchControl({ name: 'value', kind: 'unknown', reactive: false, required: false })
    expect(unknown).toMatchObject({ type: 'text', default: undefined })
    // A real string prop still blanks to '' — and a content seed still wins.
    expect(toWorkbenchControl({ name: 'title', kind: 'text', reactive: false, required: false }).default).toBe('')
    expect(toWorkbenchControl({ name: 'label', kind: 'unknown', reactive: false, required: false }, 'Save').default).toBe('Save')
  })

  it('derives a readable label from a camelCase prop', () => {
    const control = toWorkbenchControl({
      name: 'isDisabled',
      kind: 'boolean',
      reactive: false,
      required: false,
    })
    expect(control.label).toBe('Is Disabled')
    expect(control.type).toBe('bool')
  })

  it('does NOT offer a reactive prop as an editable control', () => {
    // This test previously asserted the opposite, and that was wrong. A
    // `reactive` prop is a function the component CALLS; emitting it as a text
    // control hands the component `''`, and the runtime warns
    // `Event handler "onClick" received a non-function value (string)` on every
    // render. Observed for real against the derived catalog.
    //
    // The prop is not lost — it stays in the component's `ComponentIntelligence`,
    // so the catalog JSON and the agent guide still report the full signature.
    expect(
      isEditableControl({ name: 'onClick', kind: 'reactive', reactive: true, required: false }),
    ).toBe(false)
    expect(
      isEditableControl({ name: 'label', kind: 'text', reactive: false, required: false }),
    ).toBe(true)
  })

  it('leaves reactive props out of the emitted entry', () => {
    const code = generateCatalogModule(
      [
        {
          component: ci({
            controls: [
              { name: 'label', kind: 'text', reactive: false, required: true },
              { name: 'onClick', kind: 'reactive', reactive: true, required: false },
            ],
          }),
          file: '/p/src/Button.tsx',
        },
      ],
      { root: '/p/src' },
    )
    expect(code).toContain('"key":"label"')
    expect(code).not.toContain('"key":"onClick"')
  })
})

describe('the emitted module', () => {
  it('produces a VALID empty module for a project with no components', () => {
    // A wrong `--dir` or a fresh repo is a real state. It must boot and say so,
    // not fail at import time.
    const code = generateCatalogModule([], { root: '/p/src' })
    expect(code).toContain('components: []')
    expect(code).not.toContain('undefined')
  })

  it('exports the same names with and without components', () => {
    // The app imports them by name, and a missing one stops it before it can say anything.
    const exported = (code: string): string[] => [...code.matchAll(/^export const (\w+)/gm)].map(([, name]) => name!).sort()
    const full = generateCatalogModule([{ component: ci(), file: '/p/src/Button.tsx' }], { root: '/p/src' })
    expect(exported(full)).toEqual(['__atlasHot', 'catalog'])
    expect(exported(generateCatalogModule([], { root: '/p/src' }))).toEqual(exported(full))
  })

  it('imports each component from its own file', () => {
    const code = generateCatalogModule(
      [{ component: ci({ name: 'Button' }), file: '/p/src/Button.tsx' }],
      { root: '/p/src' },
    )
    // Dynamic, and CAUGHT. A static import cannot be caught, so one component
    // whose own imports do not resolve used to fail the whole generated module
    // — the workbench died entirely instead of losing one card (#2744).
    expect(code).toContain('__load(import("/p/src/Button.tsx"))')
    expect(code).toContain('id: "button"')
    expect(code).toContain('name: "Button"')
  })

  it('isolates a failing component import so the others still render', () => {
    // The property that makes one broken component a broken CARD rather than a
    // broken workbench: every module is awaited through a rejection handler,
    // and the render path reads the captured error.
    const code = generateCatalogModule(
      [
        { component: ci({ name: 'Good' }), file: '/p/src/Good.tsx' },
        { component: ci({ name: 'Bad' }), file: '/p/src/Bad.tsx' },
      ],
      { root: '/p/src' },
    )
    expect(code).toContain('(err) => ({ __atlasError: err })')
    expect(code).toContain('__load(import("/p/src/Good.tsx"))')
    expect(code).toContain('__load(import("/p/src/Bad.tsx"))')
    // No bare static import survives — one is enough to take the module down.
    expect(code).not.toMatch(/^import \* as __mod/m)
  })

  it('reports the module\'s OWN error, not a generic "could not load"', () => {
    const code = generateCatalogModule(
      [{ component: ci({ name: 'Badge' }), file: '/p/src/Badge.tsx' }],
      { root: '/p/src' },
    )
    expect(code).toContain('__atlasError')
    expect(code).toContain('failed to load: ')
  })

  it('escapes a path so a quote or backslash cannot break the module', () => {
    const code = generateCatalogModule([{ component: ci(), file: 'C:\\p\\src\\Button.tsx' }], {
      root: 'C:\\p\\src',
    })
    expect(code).toContain(String.raw`"C:\\p\\src\\Button.tsx"`)
  })

  it('GUARDS each render, so one broken export cannot blank the workbench', () => {
    // An empty canvas reads as "this component renders nothing", which is a
    // different and far more confusing bug than "this component failed to load".
    const code = generateCatalogModule(
      [{ component: ci({ name: 'Button' }), file: '/p/src/Button.tsx' }],
      { root: '/p/src' },
    )
    expect(code).toContain("typeof Comp !== 'function'")
    expect(code).toContain('data-atlas-error')
  })

  it('falls back to the default export when the named one is absent', () => {
    const code = generateCatalogModule(
      [{ component: ci({ name: 'Button' }), file: '/p/src/Button.tsx' }],
      { root: '/p/src' },
    )
    expect(code).toContain('__mod0["Button"] ?? __mod0.default')
  })

  it('carries controls through to the entry', () => {
    const code = generateCatalogModule(
      [
        {
          component: ci({
            controls: [{ name: 'label', kind: 'text', reactive: false, required: true }],
          }),
          file: '/p/src/Button.tsx',
        },
      ],
      { root: '/p/src' },
    )
    expect(code).toContain('"key":"label"')
  })
})

describe('the project wrapper (atlas.config.ts)', () => {
  const entry = () => ({ component: ci({}), file: '/p/src/Button.tsx' })

  it('imports the config in the BROWSER and wraps every render', () => {
    const code = generateCatalogModule([entry()], {
      root: '/p/src',
      configPath: '/p/atlas.config.tsx',
    })
    expect(code).toContain('import * as __config from "/p/atlas.config.tsx"')
    // Named export wins over default.wrapper — the same resolution
    // `loadAtlasConfig` applies on the Node side.
    expect(code).toContain('typeof __config.wrapper === "function"')
    // The default's fields now resolve through `__section`, which also handles
    // `pyreon.config.ts` nesting them under `atlas`. Same invariant — a named
    // export wins over the default's — expressed once for both file shapes.
    expect(code).toContain('__config.atlas ?? __default.atlas ?? __default')
    expect(code).toContain('typeof __section.wrapper === "function"')
    // Wrapping is COMPOSED now rather than a single function, so that every
    // extension contributes instead of the last one winning.
    expect(code).toContain('__wrapAll(__el, ctx)')
    expect(code).toContain('__layers.reduceRight')
    // The recording permissions provider goes INNERMOST: a project wrapper
    // commonly carries its own static PermissionsProvider, and nearest-wins
    // context would let it shadow the workbench's RECORDING instance — the
    // Roles panel would silently audit nothing.
    expect(code).toContain("import { PermissionsProvider as __Perms } from '@pyreon/permissions'")
    expect(code).toContain('h(__Perms, { value: ctx.can }, h(__app(Comp), __p, ...__c))')
  })

  it('emits NO config import when no wrapper exists', () => {
    // A wrapper-less config must not be dragged into the browser bundle — it
    // buys nothing and can carry node-only code.
    const code = generateCatalogModule([entry()], { root: '/p/src' })
    expect(code).not.toContain('__config')
    expect(code).not.toContain('__wrapper')
    expect(code).toContain('return h(__app(Comp), __p, ...__c)')
  })
})

describe('the render ctx (derived catalogs are NOT ctx-blind)', () => {
  it('injects a logging handler for every discovered reactive prop', () => {
    const code = generateCatalogModule(
      [
        {
          component: ci({
            controls: [
              { name: 'label', kind: 'text', reactive: false, required: true },
              { name: 'onClick', kind: 'reactive', reactive: true, required: false },
              { name: 'onHover', kind: 'reactive', reactive: true, required: false },
            ],
          }),
          file: '/p/src/Button.tsx',
        },
      ],
      { root: '/p/src' },
    )
    expect(code).toContain('render: (props, ctx) =>')
    expect(code).toContain('["onClick","onHover"]')
    expect(code).toContain('ctx.logAction(name,')
    // An authored function value still runs AFTER the log — observation must
    // never swallow behaviour.
    expect(code).toContain("if (typeof fn === 'function') fn(...args)")
    // ...looked up when the event fires, never read at render time (a
    // render-time read would re-mount the preview on every edit of it).
    expect(code).toContain('const user = __arg(merged, name)')
  })

  it('does not fabricate render props while instrumenting event handlers', () => {
    // `reactive` is Atlas discovery's function-valued marker, not an event
    // marker. Before this guard, an optional `children` render prop was always
    // replaced with a logger function. Combobox therefore selected its
    // render-prop escape hatch and rendered the logger's undefined return —
    // every generated static preview was an empty card.
    const code = generateCatalogModule(
      [
        {
          component: ci({
            name: 'RenderPropCard',
            controls: [
              { name: 'children', kind: 'reactive', reactive: true, required: false },
              { name: 'renderItem', kind: 'reactive', reactive: true, required: false },
              { name: 'onSelect', kind: 'reactive', reactive: true, required: false },
            ],
          }),
          file: '/p/src/RenderPropCard.tsx',
        },
      ],
      { root: '/p/src' },
    )
    expect(code).toContain('["onSelect"]')
    expect(code).not.toContain('["children"')
    expect(code).not.toContain('"renderItem"')
  })

  it('spreads ctx.pseudo gated on IS_ROCKETSTYLE (runtime truth, never guessed)', () => {
    const code = generateCatalogModule([{ component: ci({}), file: '/p/src/X.tsx' }], {
      root: '/p/src',
    })
    expect(code).toContain('if (Comp.IS_ROCKETSTYLE) for (const [k, v] of Object.entries(ctx.pseudo)) __set(merged, k, v)')
  })

  it('emits no injection loop when nothing is reactive', () => {
    const code = generateCatalogModule([{ component: ci({}), file: '/p/src/X.tsx' }], {
      root: '/p/src',
    })
    expect(code).not.toContain('logAction')
  })
})

describe('importsAtlas (the workbench-host filter)', () => {
  it('matches real import forms, including subpaths', async () => {
    const { importsAtlas } = await import('../server')
    expect(importsAtlas(`import { el } from '@pyreon/atlas/ui'`)).toBe(true)
    expect(importsAtlas(`import '@pyreon/atlas'`)).toBe(true)
    expect(importsAtlas(`export { x } from "@pyreon/atlas/core"`)).toBe(true)
    expect(importsAtlas(`const m = await import('@pyreon/atlas/ui')`)).toBe(true)
    expect(importsAtlas(`const m = require('@pyreon/atlas')`)).toBe(true)
  })

  it('does NOT match prose — a comment mentioning the package is not a dependency', () => {
    // The first cut was `.includes('@pyreon/atlas')`: a fixture whose comment
    // said "this file must not import @pyreon/atlas" silently vanished from
    // the sidebar. Bisect this by reverting importsAtlas to the substring.
    return import('../server').then(({ importsAtlas }) => {
      expect(importsAtlas(`// no @pyreon/atlas import on purpose`)).toBe(false)
      expect(importsAtlas(`/* mentions @pyreon/atlas/ui in prose */ export const X = 1`)).toBe(false)
      expect(importsAtlas(`import { rocketstyle } from '@pyreon/rocketstyle'`)).toBe(false)
    })
  })
})

describe('derived scenarios reach the workbench catalog', () => {
  it('emits each scenario with its three-state verdict', () => {
    const verdict = (ok: boolean, checked: number) => ({
      ok,
      checked,
      a11y: { status: 'skip' as const },
      interaction: { status: 'skip' as const },
      reactivityCoverage: { status: 'skip' as const },
      leak: { status: 'skip' as const },
      snapshot: { status: 'skip' as const },
      ssrParity: { status: 'skip' as const },
    })
    const code = generateCatalogModule(
      [
        {
          component: ci({
            scenarios: [
              { id: 'b--ok', component: 'Button', name: 'Solid', args: { variant: 'solid' }, source: 'auto-variant', verify: verdict(true, 1) },
              { id: 'b--bad', component: 'Button', name: 'Empty', args: { label: '' }, source: 'auto-variant', verify: verdict(false, 1) },
              { id: 'b--unchecked', component: 'Button', name: 'Long', args: {}, source: 'auto-variant' },
            ],
          }),
          file: '/p/src/Button.tsx',
        },
      ],
      { root: '/p/src' },
    )
    expect(code).toContain('{ id: "b--ok", name: "Solid", source: "auto-variant", args: {"variant":"solid"}, verdict: "ok" }')
    expect(code).toContain('{ id: "b--bad", name: "Empty", source: "auto-variant", args: {"label":""}, verdict: "fail" }')
    // A verdict-less scenario is UNVERIFIED — not a pass. Rendering it as one
    // would be the false-green the three-state verify model exists to prevent.
    expect(code).toContain('{ id: "b--unchecked", name: "Long", source: "auto-variant", args: {}, verdict: "unverified" }')
  })

  it('emits no scenarios key when the pipeline produced none', () => {
    const code = generateCatalogModule([{ component: ci({}), file: '/p/src/X.tsx' }], {
      root: '/p/src',
    })
    expect(code).not.toContain('scenarios:')
  })
})

describe('presets reach the generated catalog', () => {
  it('serializes atlas.config.ts presets verbatim onto the catalog object', () => {
    const code = generateCatalogModule([{ component: ci({}), file: '/p/src/X.tsx' }], {
      root: '/p/src',
      presets: { viewports: [{ id: 'kiosk', label: 'Kiosk', width: 900 }] },
    })
    expect(code).toContain('presets: {"viewports":[{"id":"kiosk","label":"Kiosk","width":900}]}')
  })

  it('emits no presets key when the config has none', () => {
    const code = generateCatalogModule([{ component: ci({}), file: '/p/src/X.tsx' }], { root: '/p/src' })
    expect(code).not.toContain('presets:')
  })
})

describe('content seed in the generated module', () => {
  it('merges the seed UNDER the control values and renders through materializeContent', () => {
    const code = generateCatalogModule(
      [{ component: ci({ content: { children: 'Button' } }), file: '/p/src/Button.tsx' }],
      { root: '/p' },
    )
    expect(code).toContain("materializeContent as __content")
    expect(code).toContain("mergeArgs as __merge")
    // Seed, then the authored Default's live args (none without a config),
    // then the control values — the order the content plugin verified in.
    expect(code).toContain('const merged = __merge({"children":"Button"}, {}, props)')
    expect(code).toContain('const { props: __p, children: __c } = __content(merged, h)')
    expect(code).toContain('return h(__app(Comp), __p, ...__c)')
  })

  it('emits an empty seed — not a missing one — for a component without content', () => {
    const code = generateCatalogModule([{ component: ci(), file: '/p/src/Button.tsx' }], { root: '/p' })
    expect(code).toContain('const merged = __merge({}, {}, props)')
  })

  it('uses the seed as a text control default the panel starts from', () => {
    const control = toWorkbenchControl(
      { name: 'children', kind: 'text', reactive: false, required: false },
      'Button',
    )
    expect(control).toMatchObject({ key: 'children', type: 'text', default: 'Button' })
    // A default the component states itself still wins over the seed.
    expect(
      toWorkbenchControl({ name: 'label', kind: 'text', defaultValue: 'Save', reactive: false, required: false }, 'X').default,
    ).toBe('Save')
  })
})
