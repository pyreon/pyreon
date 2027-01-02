/**
 * Interactive prompt-flow coverage — the path `--yes` can never reach.
 *
 * The 0.33.0 crash (`Cannot read properties of undefined (reading 'label')`)
 * happened on the INTERACTIVE "Custom — pick features one by one" path. We mock
 * the prompt module (`../ui`, which replaced `@clack/prompts`) and drive the
 * real `runPrompts` / `resolveFeatures` end to
 * end — exercising `buildGroupedFeatureOptions` (the exact crash site) without
 * a TTY. A drift between FEATURE_CATEGORIES and FEATURES fails these tests.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

// ── prompt mock: message-routed returns so call ORDER doesn't matter ────────
// Shared mutable state must be `vi.hoisted` because `vi.mock` is hoisted above
// the module body — a plain `const` would be uninitialised inside the factory.
const h = vi.hoisted(() => {
  const selectReturns: Record<string, unknown> = {}
  const multiselectReturns: Record<string, unknown> = {}
  const state = {
    textReturn: 'cz-interactive-test-does-not-exist',
    confirmReturn: true as unknown,
    groupMultiselectReturn: [] as unknown,
    groupMultiselectCalls: [] as Array<{
      options: Record<string, Array<{ value: string; label: string }>>
    }>,
    multiselectCalls: [] as Array<{ message: string; initialValues?: string[] }>,
  }
  const routed = (map: Record<string, unknown>, kind: string) =>
    async ({ message }: { message: string }) => {
      for (const [prefix, value] of Object.entries(map)) {
        if (message.startsWith(prefix)) return value
      }
      throw new Error(`unexpected ${kind} prompt: "${message}"`)
    }

  return { selectReturns, multiselectReturns, state, routed }
})

const { selectReturns, multiselectReturns, state } = h

vi.mock('../ui', () => ({
  intro: vi.fn(),
  outro: vi.fn(),
  note: vi.fn(),
  cancel: vi.fn(),
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), success: vi.fn(), step: vi.fn(), message: vi.fn() },
  spinner: () => ({ start: vi.fn(), stop: vi.fn(), message: vi.fn() }),
  // Nothing in these tests cancels, so isCancel is always false.
  isCancel: () => false,
  text: vi.fn(async () => h.state.textReturn),
  confirm: vi.fn(async () => h.state.confirmReturn),
  select: vi.fn(h.routed(h.selectReturns, 'select')),
  multiselect: vi.fn(async (opts: { message: string; initialValues?: string[] }) => {
    h.state.multiselectCalls.push(opts)
    return h.routed(h.multiselectReturns, 'multiselect')(opts)
  }),
  groupMultiselect: vi.fn(
    async (opts: { options: Record<string, Array<{ value: string; label: string }>> }) => {
      h.state.groupMultiselectCalls.push(opts)
      return h.state.groupMultiselectReturn
    },
  ),
}))

import type { CliArgs } from '../args'
import { resolveFeatures, runPrompts } from '../prompts'
import { PRESETS, TEMPLATES, type TemplateId } from '../templates'

function interactiveArgs(over: Partial<CliArgs> = {}): CliArgs {
  return {
    name: undefined,
    yes: false,
    help: false,
    template: undefined,
    adapter: undefined,
    mode: undefined,
    features: undefined,
    preset: undefined,
    withFeatures: new Set<string>(),
    withoutFeatures: new Set<string>(),
    integrations: undefined,
    ai: undefined,
    compat: undefined,
    packageStrategy: undefined,
    lint: undefined,
    typedRoutes: undefined,
    ...over,
  }
}

const MODES = ['ssr-stream', 'ssr-string', 'ssg', 'spa', 'isr']

beforeEach(() => {
  state.groupMultiselectCalls.length = 0
  state.multiselectCalls.length = 0
  for (const k of Object.keys(selectReturns)) delete selectReturns[k]
  for (const k of Object.keys(multiselectReturns)) delete multiselectReturns[k]
  state.textReturn = 'cz-interactive-test-does-not-exist'
  state.confirmReturn = true
  state.groupMultiselectReturn = []
})

describe('runPrompts — full interactive flow (the user-facing path)', () => {
  it('drives the "Custom" feature picker end-to-end incl. state-tree + coolgrid (the 0.33.0 crash keys)', async () => {
    Object.assign(selectReturns, {
      Template: 'app',
      'Rendering mode': 'ssg',
      'Deployment target': 'bun',
      'Feature preset': 'custom', // ← the path that crashed
      'Package imports': 'meta',
      'Migrating from': 'none',
    })
    Object.assign(multiselectReturns, {
      'Backend integrations': ['supabase'],
      'AI tooling': ['mcp', 'claude'],
    })
    // The custom multiselect returns features — INCLUDING the two that crashed.
    state.groupMultiselectReturn = ['store', 'state-tree', 'coolgrid', 'query']

    const cfg = await runPrompts(interactiveArgs())

    expect(cfg.template).toBe('app')
    expect(MODES).toContain(cfg.renderMode)
    expect(cfg.adapter).toBeTruthy()
    expect(cfg.features).toEqual(['store', 'state-tree', 'coolgrid', 'query'])
    expect(cfg.packageStrategy).toBe('meta')
    expect(cfg.integrations).toEqual(['supabase'])
    expect(cfg.aiTools).toEqual(['mcp', 'claude'])
    expect(cfg.compat).toBe('none')
    expect(cfg.lint).toBe(true)

    // The grouped options the picker was rendered with must have a DEFINED
    // label for every option — the exact invariant the crash violated.
    expect(state.groupMultiselectCalls).toHaveLength(1)
    const groups = state.groupMultiselectCalls[0]!.options
    for (const options of Object.values(groups)) {
      for (const opt of options) {
        expect(opt.label, `option "${opt.value}" label`).toBeTruthy()
      }
    }
    const allValues = Object.values(groups).flat().map((o) => o.value)
    expect(allValues).toContain('state-tree')
    expect(allValues).toContain('coolgrid')
  })

  it('a non-custom preset selection skips the multiselect and uses the preset features', async () => {
    Object.assign(selectReturns, {
      Template: 'app',
      'Rendering mode': 'ssr-stream',
      'Deployment target': 'vercel',
      'Feature preset': 'standard',
      'Package imports': 'meta',
      'Migrating from': 'none',
    })
    Object.assign(multiselectReturns, {
      'Backend integrations': [],
      'AI tooling': ['mcp'],
    })

    const cfg = await runPrompts(interactiveArgs())

    expect(cfg.features).toEqual([...PRESETS.standard.features])
    expect(state.groupMultiselectCalls).toHaveLength(0) // picker not shown for a preset
  })
})

// An integration needs an account and its keys; without them the project does not work.
describe('integrations are chosen, never a default answer', () => {
  const templates = Object.keys(TEMPLATES) as TemplateId[]

  it.each(templates)('%s: --yes adds none', async (template) => {
    const cfg = await runPrompts(interactiveArgs({ name: 'cz-yes', yes: true, template }))
    expect(cfg.integrations).toEqual([])
  })

  it.each(templates)('%s: none is selected when the question is asked', async (template) => {
    Object.assign(multiselectReturns, { 'Backend integrations': [] })
    // Every other question is answered by its flag.
    await runPrompts(
      interactiveArgs({
        name: 'cz-asked',
        template,
        mode: TEMPLATES[template].defaultMode,
        adapter: TEMPLATES[template].defaultAdapter,
        features: [],
        packageStrategy: 'meta',
        ai: [],
        compat: 'none',
        lint: false,
        typedRoutes: false,
      }),
    )
    expect(state.multiselectCalls).toHaveLength(1)
    expect(state.multiselectCalls[0]?.initialValues ?? []).toEqual([])
  })
})

describe('resolveFeatures — interactive branches in isolation', () => {
  it('custom preset → grouped multiselect result, with --with/--no composed on top', async () => {
    selectReturns['Feature preset'] = 'custom'
    state.groupMultiselectReturn = ['store', 'query']
    const features = await resolveFeatures(
      interactiveArgs({ withFeatures: new Set(['coolgrid']), withoutFeatures: new Set(['query']) }),
      ['store', 'query'],
      false,
    )
    // started [store, query], +coolgrid, -query → [store, coolgrid]
    expect(features.sort()).toEqual(['coolgrid', 'store'])
  })

  it('every preset offered interactively resolves to its declared features', async () => {
    for (const id of Object.keys(PRESETS)) {
      selectReturns['Feature preset'] = id
      const features = await resolveFeatures(interactiveArgs(), [], false)
      expect(features.sort()).toEqual([...PRESETS[id as keyof typeof PRESETS].features].sort())
    }
  })
})

describe('runPrompts — isr mode + typed routes (zero-modes-dx N)', () => {
  it('isr filters the static adapter from the deploy select; typedRoutes confirm lands in config', async () => {
    const p = await import('../ui')
    ;(p.select as ReturnType<typeof vi.fn>).mockClear()
    Object.assign(selectReturns, {
      Template: 'app',
      'Rendering mode': 'isr',
      'Deployment target': 'node',
      'Feature preset': 'minimal',
      'Package imports': 'meta',
      'Migrating from': 'none',
    })
    Object.assign(multiselectReturns, {
      'Backend integrations': [],
      'AI tooling': [],
    })
    state.confirmReturn = true // lint + typedRoutes confirms
    const cfg = await runPrompts(interactiveArgs())
    expect(cfg.renderMode).toBe('isr')
    expect(cfg.typedRoutes).toBe(true)
    const deployCall = (p.select as ReturnType<typeof vi.fn>).mock.calls.find(
      (c) => (c[0] as { message: string }).message === 'Deployment target',
    )
    expect(deployCall).toBeDefined()
    const values = (deployCall![0] as { options: Array<{ value: string }> }).options.map(
      (o) => o.value,
    )
    expect(values).toContain('node')
    expect(values).not.toContain('static')
  })

  it('--no-typed-routes arg skips the prompt and lands false', async () => {
    Object.assign(selectReturns, {
      Template: 'app',
      'Rendering mode': 'ssg',
      'Deployment target': 'static',
      'Feature preset': 'minimal',
      'Package imports': 'meta',
      'Migrating from': 'none',
    })
    Object.assign(multiselectReturns, {
      'Backend integrations': [],
      'AI tooling': [],
    })
    const cfg = await runPrompts(interactiveArgs({ typedRoutes: false }))
    expect(cfg.typedRoutes).toBe(false)
  })
})

describe('runPrompts — flag conflicts fail loudly instead of being silently overridden', () => {
  const exitWith = () =>
    vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`exit:${code}`)
    }) as never)

  it('--adapter static with an SSR mode is refused (static cannot render per request)', async () => {
    const exit = exitWith()
    try {
      for (const mode of ['ssr-stream', 'ssr-string'] as const) {
        await expect(
          runPrompts(interactiveArgs({ yes: true, name: 'cz-flag-conflict-does-not-exist', template: 'app', mode, adapter: 'static' })),
        ).rejects.toThrow('exit:2')
      }
      const cfg = await runPrompts(interactiveArgs({ yes: true, name: 'cz-flag-conflict-does-not-exist', template: 'app', mode: 'ssg', adapter: 'static' }))
      expect(cfg.adapter).toBe('static')
    } finally {
      exit.mockRestore()
    }
  })

  it('--mode that a mode-forcing template cannot honor is refused, not overridden', async () => {
    const exit = exitWith()
    try {
      await expect(
        runPrompts(interactiveArgs({ yes: true, name: 'cz-flag-conflict-does-not-exist', template: 'blog', mode: 'ssr-stream' })),
      ).rejects.toThrow('exit:2')
      const cfg = await runPrompts(interactiveArgs({ yes: true, name: 'cz-flag-conflict-does-not-exist', template: 'blog', mode: 'ssg' }))
      expect(cfg.renderMode).toBe('ssg')
    } finally {
      exit.mockRestore()
    }
  })
})

describe('--pm is not an alias for the import strategy', () => {
  it('fails with a message naming --packages instead of a meta|individual enum error', async () => {
    const { parseArgs } = await import('../args')
    expect(() => parseArgs(['my-app', '--pm', 'bun'])).toThrow(/--pm is not a flag.*--packages meta\|individual/)
    expect(parseArgs(['my-app', '--packages', 'individual']).packageStrategy).toBe('individual')
  })

  it.each([['--package-strategy', 'individual'], ['--package-strategy=individual']])('%s is refused, and the message names --packages', async (...flag) => {
    const { parseArgs } = await import('../args')
    expect(() => parseArgs(['my-app', ...flag])).toThrow('--package-strategy is not a flag: use --packages meta|individual.')
  })
})

describe('runPrompts: --preset brings its mode and its target', () => {
  const PICKS: [string, Partial<CliArgs>, string, string][] = [
    ['app, minimal', { template: 'app', preset: 'minimal' }, 'spa', 'static'],
    ['app, standard', { template: 'app', preset: 'standard' }, 'ssr-stream', 'vercel'],
    ['monorepo, minimal', { template: 'monorepo', preset: 'minimal' }, 'spa', 'static'],
    ['another target', { template: 'app', preset: 'minimal', adapter: 'node' }, 'spa', 'node'],
    ['another mode, which a static host cannot serve', { template: 'app', preset: 'minimal', mode: 'ssr-string' }, 'ssr-string', 'vercel'],
    ['another mode, which it can', { template: 'app', preset: 'minimal', mode: 'ssg' }, 'ssg', 'static'],
    ['--features instead of the preset', { template: 'app', preset: 'minimal', features: ['store'] }, 'ssr-stream', 'vercel'],
    ['blog has one mode, and its own target', { template: 'blog', preset: 'full' }, 'ssg', 'static'],
    ['dashboard has one mode, and its own target', { template: 'dashboard', preset: 'minimal' }, 'ssr-stream', 'vercel'],
    ['no preset', { template: 'app' }, 'ssr-stream', 'vercel'],
  ]
  it.each(PICKS)('%s', async (_label, over, mode, adapter) => {
    const cfg = await runPrompts(interactiveArgs({ name: 'cz-preset-does-not-exist', yes: true, ...over }))
    expect([cfg.renderMode, cfg.adapter]).toEqual([mode, adapter])
  })

  it('offers them as the answers that are already chosen', async () => {
    const p = await import('../ui')
    const select = p.select as ReturnType<typeof vi.fn>
    select.mockClear()
    Object.assign(selectReturns, {
      'Rendering mode': 'spa',
      'Deployment target': 'static',
      'Package imports': 'meta',
      'Migrating from': 'none',
    })
    Object.assign(multiselectReturns, { 'Backend integrations': [], 'AI tooling': [] })
    await runPrompts(interactiveArgs({ template: 'app', preset: 'minimal' }))
    const chosen = select.mock.calls.map(([asked]) => [asked.message, asked.initialValue])
    expect(chosen).toContainEqual(['Rendering mode', 'spa'])
    expect(chosen).toContainEqual(['Deployment target', 'static'])
  })
})
