/**
 * In an app with `pyreon({ compat: 'react' })` React's own way is right, so a
 * rule that explains Pyreon's JSX says nothing there. A file written for Pyreon
 * in the same app is checked as before.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { COMPONENTS_WITH_PACKAGES, ORDINARY_COMPONENTS } from '@pyreon/test-utils/ordinary-components'
import { describe, expect, it, vi } from 'vitest'
import { AstCache } from '../cache'
import { runCli } from '../cli'
import { getPreset } from '../config/presets'
import { resolveLintConfig } from '../lint'
import { allRules } from '../rules/index'
import { lintFile } from '../runner'
import type { LintConfig, PresetName } from '../types'
import { COMPAT_LAYERS, type CompatLayer } from '../utils/compat-layer'
import { explainRuleState } from '../why-off'
import { configWith, inLayer, project } from './compat-project'

/** `rule:line` of every finding, without the `pyreon/` in front. */
const findings = (file: string, source: string, severities = ['error'], preset: PresetName = 'recommended'): string[] =>
  lintFile(file, source, allRules, getPreset(preset))
    .diagnostics.filter((d) => severities.includes(d.severity))
    .map((d) => `${d.ruleId.replace('pyreon/', '')}:${d.loc.line}`)

/** Runs the command without the config of this repository. */
async function lintCommand(...args: string[]): Promise<string> {
  const config = join(dirname(project({})), 'none.json')
  writeFileSync(config, '{}')
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  try {
    await runCli(['--config', config, ...args])
    return log.mock.calls.join('\n')
  } finally {
    log.mockRestore()
  }
}

const rulesOf = (file: string, source: string, severities?: string[]): string[] =>
  [...new Set(findings(file, source, severities).map((f) => f.split(':')[0] ?? ''))].sort()

describe('two files with the same text', () => {
  it('are each read by their own layer', () => {
    const source = `import { useEffect } from 'react'\nexport const Nav = () => { useEffect(() => { document.title = 'x' }); return <p>x</p> }\n`
    const cache = new AstCache()
    const count = (file: string): number =>
      lintFile(file, source, allRules, { rules: { 'pyreon/no-window-in-ssr': 'error' } }, cache).diagnostics.length
    expect([count(inLayer('react')), count(project({})), count(inLayer('react'))]).toEqual([0, 1, 0])
  })
})

describe('an ordinary component of the framework', () => {
  describe.each(COMPAT_LAYERS)('in a %s app', (layer) => {
    it.each(['recommended', 'strict', 'best-practices'] as const)('is right as it is, by the preset %s', (preset) => {
      expect(findings(inLayer(layer), ORDINARY_COMPONENTS[layer], ['error', 'warn', 'info'], preset)).toEqual([])
    })

    it('is what --fix leaves as it is', async () => {
      const file = inLayer(layer)
      writeFileSync(file, ORDINARY_COMPONENTS[layer])
      await lintCommand('--fix', '--preset', 'strict', file)
      expect(readFileSync(file, 'utf8')).toBe(ORDINARY_COMPONENTS[layer])
    })

    it('is right in any project when the file names the layer itself', () => {
      const source = `/** @jsxImportSource @pyreon/${layer}-compat */\n${ORDINARY_COMPONENTS[layer]}`
      expect(findings(project({}), source, ['error', 'warn', 'info'])).toEqual([])
    })
  })

  it('gets the advice to use a function of Pyreon in a plain Pyreon app only', () => {
    const plain = project({ vite: configWith('') })
    expect(rulesOf(plain, ORDINARY_COMPONENTS.react, ['info'])).toEqual([
      'no-raw-addeventlistener',
      'no-raw-localstorage',
      'no-raw-setinterval',
      'prefer-use-is-active',
    ])
  })

  it('has its errors in a plain Pyreon app', () => {
    const plain = project({ vite: configWith('') })
    expect(rulesOf(plain, ORDINARY_COMPONENTS.react)).toEqual([
      'no-classname',
      'no-htmlfor',
      'no-props-destructure',
      'no-window-in-ssr',
    ])
    expect(rulesOf(plain, ORDINARY_COMPONENTS.vue)).toEqual(['no-props-destructure', 'no-window-in-ssr'])
    expect(rulesOf(plain, ORDINARY_COMPONENTS.solid)).toEqual(['no-missing-for-by', 'no-window-in-ssr'])
  })
})

describe('a component with packages that have names of Pyreon’s too', () => {
  it.each(Object.entries(COMPONENTS_WITH_PACKAGES))('is right as it is in %s', (layer, source) => {
    for (const preset of ['recommended', 'strict', 'best-practices'] as const) {
      expect(findings(inLayer(layer as keyof typeof COMPONENTS_WITH_PACKAGES), source, ['error', 'warn', 'info'], preset), preset).toEqual([])
    }
  })
})

/**
 * A rule that goes by the names of Pyreon's exports (`about`), with a file that it reports. `Name` in the first line
 * stands for the import.
 */
const ABOUT: Record<string, readonly [name: string, code: string]> = {
  'no-async-effect': ['effect', 'effect(async () => { await save(count()) })'],
  'no-bare-signal-in-jsx': ['signal', 'const count = signal(0)\nexport const A = () => <p>{count()}</p>'],
  'no-effect-assignment': ['effect', 'effect(() => { total.update((n) => n + count()) })'],
  'no-effect-in-for': ['effect', 'export const A = (props) => <For each={props.items} by={(i) => i.id}>{(i) => { effect(() => log(i)); return <li /> }}</For>'],
  'no-effect-in-mount': ['effect', 'export const A = () => { onMount(() => { effect(() => { total.set(count()) }) }); return null }'],
  'no-guard-only-signal-reads-in-effect': ['effect', 'const count = signal(0)\nlet ready = false\nexport function A() { effect(() => { if (!ready) return; log(count()) }) }'],
  'no-imperative-effect-on-create': ['effect', "export function A() { effect(() => { document.title = 'a' }); return null }"],
  'no-index-as-by': ['For', 'export const A = (props) => <For each={props.items} by={(_, index) => index}>{(i) => <li />}</For>'],
  'no-missing-for-by': ['For', 'export const A = (props) => <For each={props.items}>{(i) => <li />}</For>'],
  'no-mount-in-effect': ['effect', 'effect(() => { onMount(() => {}) })'],
  'no-nested-effect': ['effect', 'effect(() => { effect(() => log(count())) })'],
  'no-peek-in-tracked': ['effect', 'effect(() => { log(count.peek()) })'],
  'no-signal-call-write': ['signal', 'const count = signal(0)\ncount(5)'],
  'no-signal-in-loop': ['signal', 'for (const a of items) all.push(signal(a))'],
  'no-signal-in-props': ['signal', 'const count = signal(0)\nexport const A = () => <Badge text={count()} />'],
  'no-signal-leak': ['signal', 'export function A() { const count = signal(0); return null }'],
  'no-stale-for-item-field': [
    'For',
    'const rows = signal([])\nconst done = (id) => rows.update((all) => all.map((row) => (row.id === id ? { ...row, done: true } : row)))\nexport const A = () => <For each={rows} by={(row) => row.id}>{(row) => <li>{row.done ? 1 : 2}</li>}</For>',
  ],
  'no-submit-without-validation': ['useForm', 'const form = useForm({ onSubmit: save })'],
  'no-theme-outside-provider': ['useTheme', 'export const A = () => { const theme = useTheme(); return <p style={theme} /> }'],
  'no-unbatched-updates': ['signal', 'const save = () => { a.set(1); b.set(2); c.set(3) }'],
  'no-unguarded-async-signal-write': ['signal', 'const user = signal(null)\nexport async function load(id) { const found = await get(id); user.set(found) }'],
  'no-unregistered-field': ['useField', "export const A = () => { const name = useField('name'); return null }"],
  'overlay-a11y': ['Overlay', 'export const A = () => <Overlay open />'],
  'prefer-computed': ['effect', 'effect(() => { total.set(count()) })'],
  'query-options-as-function': ['useQuery', "const list = useQuery({ queryKey: ['a'], queryFn: load })"],
  'toast-a11y': ['Toaster', 'export const A = () => <Toast />'],
  'use-by-not-key': ['For', 'export const A = (props) => <For each={props.items} key={(i) => i.id}>{(i) => <li />}</For>'],
}

/** In a file of the server. */
const ABOUT_SERVER: Record<string, readonly [name: string, code: string]> = {
  'prefer-request-context': ['signal', 'export const user = signal(null)'],
}

/** The rule is for a file that Pyreon's compiler does not see, as a test. */
const FILES: Record<string, string> = { 'no-signal-in-props': 'Tasks.test.tsx' }

describe('a rule about exports of Pyreon', () => {
  const run = (id: string, file: string, source: string, named?: readonly string[]): number =>
    lintFile(file, source, allRules, { rules: { [`pyreon/${id}`]: 'warn' }, ...(named ? { named } : {}) }).diagnostics.length

  it.each(Object.entries({ ...ABOUT, ...ABOUT_SERVER }))('%s', (id, [name, code]) => {
    const at = (file: string): string => join(dirname(file), FILES[id] ?? (id in ABOUT_SERVER ? 'entry-server.ts' : 'Tasks.tsx'))
    const app = at(inLayer('react'))
    const pyreon = id.startsWith('query-') ? '@pyreon/query' : '@pyreon/core'
    // In the app of a framework the name alone says nothing.
    for (const from of ['', `import { ${name} } from 'x'\n`, `import { ${name} } from './own'\n`, `import { ${name} } from '@pyreon/react-compat'\n`, `import { other as ${name} } from '${pyreon}'\n`]) {
      expect(run(id, app, from + code), from).toBe(0)
    }
    expect(run(id, app, `import { ${name} } from '${pyreon}'\n${code}`), 'imported from Pyreon').toBeGreaterThan(0)
    expect(run(id, app, code, [`pyreon/${id}`]), 'set in the config').toBeGreaterThan(0)
    expect(run(id, at(project({ vite: configWith('') })), code), 'in a Pyreon app').toBeGreaterThan(0)
  })

  it('has a file here', () => {
    const ids = allRules.filter((rule) => rule.meta.about).map((rule) => rule.meta.id.replace('pyreon/', ''))
    expect(Object.keys({ ...ABOUT, ...ABOUT_SERVER }).sort()).toEqual(ids.sort())
  })
})

describe('a rule about the stores of @pyreon/store', () => {
  const RULES = {
    'no-mutate-store-state': ['Cart.tsx', 'export function Cart() { const cart = useCartStore(); cart.count.set(1); return null }'],
    'no-store-outside-provider': ['entry-server.ts', 'export const render = () => useCartStore()'],
  } as const
  const STORE = "import { defineStore } from '@pyreon/store'\nexport const useCartStore = defineStore('cart', () => ({ count: signal(0) }))\n"
  const OWN = 'export const useCartStore = () => useContext(CartContext)\n'
  const ZUSTAND = "import { create } from 'zustand'\nexport const useCartStore = create(() => ({ count: new Map() }))\n"

  /** Does the rule report the use of `useCartStore`, which `line` imports? `files` are in `src` of the app. */
  const reports = (id: keyof typeof RULES, at: string, line: string, files: Record<string, string> = {}): boolean => {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dirname(at), name)), { recursive: true })
      writeFileSync(join(dirname(at), name), text)
    }
    const [name, code] = RULES[id]

    return lintFile(join(dirname(at), name), `${line}\n${code}\n`, allRules, { rules: { [`pyreon/${id}`]: 'warn' } }).diagnostics.length > 0
  }
  const inApp = (): string => inLayer('react', '@pyreon/store')

  describe.each(Object.keys(RULES) as (keyof typeof RULES)[])('%s', (id) => {
    it('reports the file that uses the store of another file', () => {
      for (const at of [inApp, () => project({ vite: configWith('') })]) {
        expect(reports(id, at(), "import { useCartStore } from './stores/cart'", { 'stores/cart.ts': STORE })).toBe(true)
        expect(reports(id, at(), "import { useCartStore } from './stores/cart.js'", { 'stores/cart.ts': STORE })).toBe(true)
        expect(reports(id, at(), "import { useCartStore } from './stores'", { 'stores/index.ts': STORE })).toBe(true)
        expect(reports(id, at(), "import useCartStore from './cart'", { 'cart.ts': STORE.replace('export const useCartStore =', 'export default') })).toBe(true)
        expect(reports(id, at(), "import { useBasket as useCartStore } from './cart'", { 'cart.ts': STORE.replace('useCartStore', 'useBasket') })).toBe(true)
        expect(reports(id, at(), STORE)).toBe(true)
      }
    })

    it('leaves a hook of the same name alone when its file makes no store of Pyreon', () => {
      for (const at of [inApp, () => project({ vite: configWith('') })]) {
        for (const text of [OWN, ZUSTAND, 'export function useCartStore() { return useContext(CartContext) }\n']) {
          expect(reports(id, at(), "import { useCartStore } from './cart'", { 'cart.tsx': text }), text).toBe(false)
          expect(reports(id, at(), text), text).toBe(false)
        }
        expect(reports(id, at(), "import useCartStore from './cart'", { 'cart.ts': 'export default () => useContext(CartContext)\n' })).toBe(false)
        expect(reports(id, at(), "import { useCartStore } from './cart.js'", { 'cart.ts': OWN })).toBe(false)
        expect(reports(id, at(), "import { useCartStore } from './stores'", { 'stores/index.ts': OWN })).toBe(false)
        expect(reports(id, at(), "import { useSyncExternalStore as useCartStore } from 'react'")).toBe(false)
      }
    })

    it('goes by the dependency where nobody finds the file', () => {
      const lines = ['', "import { useCartStore } from '~/stores/cart'", "import { useCartStore } from '@acme/stores'", "import { useCartStore } from './none'"]
      for (const line of lines) {
        expect(reports(id, inApp(), line), line).toBe(true)
        expect(reports(id, inLayer('react'), line), line).toBe(false)
        expect(reports(id, project({ vite: configWith('') }), line), line).toBe(true)
      }
      // A list of exports passes the hook on.
      const list = { 'stores/index.ts': "export { useCartStore } from './cart'\n" }
      expect(reports(id, inApp(), "import { useCartStore } from './stores'", list)).toBe(true)
    })
  })
})

/** A rule whose advice is wrong on a layer (`notInCompat`), with a file that it reports and the layers where it is right. */
const ADVICE: Record<string, readonly [code: string, rightIn: readonly CompatLayer[]]> = {
  'no-and-conditional': ['export const A = () => <div>{open() && <p />}</div>', ['solid']],
  'no-classname': ['export const A = () => <p className="a" />', ['vue', 'solid', 'svelte']],
  'no-context-destructure': ['export const A = () => { const { mode } = useContext(Theme); return <p class={mode} /> }', ['vue', 'solid', 'svelte']],
  'no-htmlfor': ['export const A = () => <label htmlFor="a" />', ['vue', 'solid', 'svelte']],
  'no-inline-style-object': ["export const A = () => <p style={{ width: '1em' }} />", []],
  'no-iterate-children-without-resolve': ['export const A = (props) => cloneVNode(props.children, { id: 1 })', []],
  'no-map-in-jsx': ['export const A = (props) => <ul>{props.items.map((i) => <li>{i}</li>)}</ul>', ['solid']],
  'no-onchange': ['export const A = () => <input onChange={save} />', []],
  'no-props-destructure': ['export const A = ({ title }) => <p>{title}</p>', ['solid']],
  'no-raw-addeventlistener': ["onMount(() => { window.addEventListener('resize', draw) })", []],
  'no-raw-css-string': ['export const A = () => <Box css="color: red" />', []],
  'no-raw-localstorage': ["export const A = () => { const mode = localStorage.getItem('mode'); return <p class={mode} /> }", []],
  'no-raw-setinterval': ['export const A = () => { setInterval(draw, 100); return <p /> }', ['svelte']],
  'no-ternary-conditional': ['export const A = () => <div>{open() ? <p /> : <b />}</div>', ['solid']],
  'prefer-cx': ['export const A = () => <p class={`a ${b}`} />', []],
  'prefer-isserver': ["export const isBrowser = typeof window !== 'undefined'", []],
  'prefer-show-over-display': ["export const A = () => <p style={{ display: open() ? 'block' : 'none' }} />", ['solid']],
  'prefer-style-modifier': ['export const A = () => <Box css={css`color: red;`} />', []],
  'prefer-use-is-active': ["export const isHome = () => location.pathname === '/'", []],
}

describe('a rule whose advice is wrong on a layer', () => {
  it.each(Object.entries(ADVICE))('%s', (id, [code, rightIn]) => {
    const reports = (file: string): boolean =>
      lintFile(file, code, allRules, { rules: { [`pyreon/${id}`]: 'warn' } }).diagnostics.length > 0
    expect(reports(project({ vite: configWith('') })), 'in a Pyreon app').toBe(true)
    expect(COMPAT_LAYERS.filter((layer) => reports(inLayer(layer)))).toEqual(rightIn)
  })

  it('has a file here', () => {
    const ids = allRules.filter((rule) => rule.meta.notInCompat).map((rule) => rule.meta.id.replace('pyreon/', ''))
    expect(Object.keys(ADVICE).sort()).toEqual(ids.sort())
  })
})

describe('a rule that the config sets by its id', () => {
  const source = 'export const Card = ({ title }) => <h2 className="a">{title}</h2>\n'
  const both = ['no-classname:1', 'no-props-destructure:1']
  const on = { 'pyreon/no-classname': 'error', 'pyreon/no-props-destructure': 'error' } as const
  const found = (config: LintConfig): string[] =>
    lintFile(inLayer('react'), source, allRules, config).diagnostics.map((d) => `${d.ruleId.replace('pyreon/', '')}:${d.loc.line}`).sort()

  it('is on in a layer that silences it', () => {
    expect(found(resolveLintConfig(null))).toEqual([])
    expect(found(resolveLintConfig({ rules: on }))).toEqual(both)
    expect(found(resolveLintConfig(null, { ruleOverrides: on }))).toEqual(both)
    expect(found(resolveLintConfig({ rules: on }, { ruleOverrides: { 'pyreon/no-classname': 'off' } }))).toEqual(['no-props-destructure:1'])
  })

  it('and not by a preset or a group', () => {
    expect(found(resolveLintConfig({ preset: 'strict', groups: { pyreon: 'error' } }))).toEqual([])
  })
})

describe('a file written for Pyreon in a compat app', () => {
  it('is checked when it says so in its first line', () => {
    const source = `/** @jsxImportSource @pyreon/core */\n${ORDINARY_COMPONENTS.react}`
    expect(findings(inLayer('react'), source)).toEqual(findings(project({ vite: configWith('') }), source))
  })

  it.each([
    ['inline', "export const Likes = nativeCompat(({ label }: { label: string }) => <b>{label}</b>)"],
    ['by name', 'function Likes({ label }: { label: string }) {\n  return <b>{label}</b>\n}\nexport default nativeCompat(Likes)'],
    ['by name, as a constant', 'const Likes = ({ label }: { label: string }) => <b>{label}</b>\nexport default nativeCompat(Likes)'],
    ['in its body', 'export const Likes = nativeCompat((props: { label: string }) => {\n  const { label } = props\n  return <b>{label}</b>\n})'],
  ])('is checked for destructured props when `nativeCompat` gets the component %s', (_how, component) => {
    const source = `import { nativeCompat } from '@pyreon/core'\n${component}\nexport const Card = ({ title }: { title: string }) => <h2>{title}</h2>\nexport const Row = memo(({ text }: { text: string }) => <p>{text}</p>)\n`
    expect(rulesOf(inLayer('react'), source)).toEqual(['no-props-destructure'])
    expect(findings(inLayer('react'), source)).toHaveLength(1)
  })
})

describe('an attribute has the name of its framework', () => {
  const label = `export const Label = () => <label className="a" htmlFor="b" />`

  it.each(['react', 'preact'] as const)('className and htmlFor are right in %s', (layer) => {
    expect(findings(inLayer(layer), label)).toEqual([])
  })

  it.each(['vue', 'solid', 'svelte'] as const)('className and htmlFor are wrong in %s', (layer) => {
    expect(rulesOf(inLayer(layer), label)).toEqual(['no-classname', 'no-htmlfor'])
  })
})

describe('a browser global', () => {
  const useIn = (hook: string, from: string, call = hook): string =>
    `import { ${hook} } from '${from}'\nexport function Page() {\n  ${call}(() => {\n    document.title = 'x'\n    document.querySelector('p')\n  })\n  return <p>text</p>\n}\n`
  const RULES = ['no-dom-in-setup', 'no-window-in-ssr']
  const ANY = ['error', 'warn']

  it.each([
    ['react', 'react', 'useEffect'],
    ['react', 'react', 'useLayoutEffect'],
    ['react', 'react', 'useInsertionEffect'],
    ['react', 'react', 'useImperativeHandle'],
    ['react', '@pyreon/react-compat', 'useEffect'],
    ['preact', 'preact/hooks', 'useEffect'],
    ['preact', '@preact/signals', 'useSignalEffect'],
    ['vue', 'vue', 'onBeforeMount'],
    ['vue', 'vue', 'onMounted'],
    ['vue', 'vue', 'onBeforeUpdate'],
    ['vue', 'vue', 'onUpdated'],
    ['vue', 'vue', 'watchPostEffect'],
    ['vue', 'vue', 'onBeforeUnmount'],
    ['vue', 'vue', 'onUnmounted'],
    ['vue', 'vue', 'onActivated'],
    ['vue', 'vue', 'onDeactivated'],
    ['solid', 'solid-js', 'createEffect'],
    ['solid', 'solid-js', 'onMount as whenShown', 'whenShown'],
    ['svelte', 'svelte', 'onMount as whenShown', 'whenShown'],
    ['svelte', 'svelte', 'beforeUpdate'],
    ['svelte', 'svelte', 'afterUpdate'],
  ] as const)('is safe in %s: %s, %s', (layer, from, hook, call: string = hook) => {
    expect(rulesOf(inLayer(layer), useIn(hook, from, call), ANY)).toEqual([])
  })

  it.each([
    ['react', 'react', 'useMemo'],
    ['react', 'react', 'useState'],
    ['vue', 'vue', 'watchEffect'],
    ['solid', 'solid-js', 'createRenderEffect'],
    ['solid', 'solid-js', 'createMemo'],
    ['svelte', 'svelte', 'onDestroy'],
    ['react', './my-hooks', 'useEffect'],
  ] as const)('is reported where a server runs it: %s, %s, %s', (layer, from, hook) => {
    expect(rulesOf(inLayer(layer), useIn(hook, from), ANY)).toEqual(RULES)
  })

  const inWatcher = (vue: string, call: string): string =>
    `import { ${vue} } from 'vue'\nexport function Page(props) {\n  ${call.replace('…', "document.title = 'x'\n    document.querySelector('p')")}\n  return <p>text</p>\n}\n`

  it('is safe in a watcher that Vue calls when the page has changed', () => {
    const rules = (vue: string, call: string) => rulesOf(inLayer('vue'), inWatcher(vue, call), ANY)
    expect(rules('watchEffect', "watchEffect(() => {\n    …\n  }, { flush: 'post' })")).toEqual([])
    expect(rules('watchEffect', "watchEffect(() => {\n    …\n  }, { 'flush': 'post' as const })")).toEqual([])
    expect(rules('watchEffect', "watchEffect(() => {\n    …\n  }, { flush: 'pre' })")).toEqual(RULES)
    expect(rules('watchEffect', 'watchEffect(() => {\n    …\n  }, options)')).toEqual(RULES)
    expect(rules('watch', 'watch(() => props.open, () => {\n    …\n  })')).toEqual([])
    expect(rules('watch', 'watch(() => {\n    …\n  }, () => {})')).toEqual(RULES)
  })

  it.each([
    ['{ immediate: true }', RULES],
    ["{ flush: 'post', 'immediate': true as const }", RULES],
    ['{ immediate }', RULES],
    ['{ immediate: props.open }', RULES],
    ['{ [name]: true }', RULES],
    ['{ immediate: false, ...options }', RULES],
    ['options', RULES],
    ['...options', RULES],
    ['{}', []],
    ['{ deep: true }', []],
    ['{ immediate: false }', []],
    ['{ ...options, immediate: false as const }', []],
  ])('runs in the setup when the options of a watcher say immediate, or may say it: %s', (options, expected) => {
    const call = `watch(() => props.open, () => {\n    …\n  }, ${options})`
    expect(rulesOf(inLayer('vue'), inWatcher('watch', call), ANY)).toEqual(expected)
    // Pyreon's own `watch` has the option too.
    const inPyreon = inWatcher('watch', call).replace("'vue'", "'@pyreon/reactivity'")
    expect(rulesOf(project({}), inPyreon, ANY).filter((rule) => RULES.includes(rule))).toEqual(expected)
  })

  it('is on the page after nextTick, which a server runs too', () => {
    expect(rulesOf(inLayer('vue'), useIn('nextTick', 'vue'), ANY)).toEqual(['no-window-in-ssr'])
  })

  it('is safe in what Solid’s on() gives to an effect', () => {
    const rules = (call: string, body = "document.title = 'x'\n    document.querySelector('p')") =>
      rulesOf(inLayer('solid'), `import { createEffect, createMemo, on } from 'solid-js'\nexport function Page(props) {\n  ${call.replace('…', body)}\n  return <p>text</p>\n}\n`, ANY)
    expect(rules('createEffect(on(() => props.open, () => {\n    …\n  }))')).toEqual([])
    expect(rules('createEffect(on([() => props.open, () => props.id], () => {\n    …\n  }, { defer: true }))')).toEqual([])
    expect(rules('const title = createMemo(on(() => props.open, () => {\n    …\n  }))')).toEqual(RULES)
  })

  it('is safe under another name of the hook', () => {
    expect(rulesOf(inLayer('react'), useIn('useEffect as whenShown', 'react', 'whenShown'), ANY)).toEqual([])
    const whole = (call: string): string => useIn('useEffect', 'react', call).replace('{ useEffect }', 'React')
    expect(rulesOf(inLayer('react'), whole('React.useEffect'), ANY)).toEqual([])
    expect(rulesOf(inLayer('react'), whole('React[useEffect]'), ANY)).toEqual(RULES)
  })

  const inPage = (body: string): string =>
    `import { useCallback, useEffect, useSyncExternalStore } from 'react'\nexport function Page() {\n${body}\n  return <button onClick={go}>go</button>\n}\n`

  it('is safe in a function that only effects and handlers call', () => {
    expect(findings(inLayer('react'), inPage('  const go = () => window.scrollTo(0, 0)\n  useEffect(() => go(), [go, , open])'))).toEqual([])
    expect(findings(inLayer('react'), inPage('  const go = useCallback(() => window.scrollTo(0, 0), [])'))).toEqual([])
    expect(
      findings(
        inLayer('react'),
        inPage('  const top = () => window.scrollTo(0, 0)\n  const go = useCallback(() => top(), [top])'),
      ),
    ).toEqual([])
  })

  it('is reported in a function that the component calls as well', () => {
    expect(rulesOf(inLayer('react'), inPage('  const go = useCallback(() => window.scrollTo(0, 0), [])\n  go()'))).toEqual([
      'no-window-in-ssr',
    ])
  })

  it('is safe in useSyncExternalStore when the server has a snapshot of its own', () => {
    const online = (more: string): string =>
      inPage(`  const go = useSyncExternalStore((changed) => (window.ononline = changed), () => navigator.onLine${more})`)
    expect(findings(inLayer('react'), online(', () => true'))).toEqual([])
    expect(findings(inLayer('react'), online(''))).toHaveLength(1)
  })

  it.each(['componentDidMount', 'componentDidUpdate', 'componentWillUnmount'])('is safe in the method %s of a class', (method) => {
    const source = `import { Component } from 'react'\nexport class Page extends Component {\n  ${method}() {\n    document.title = 'x'\n  }\n  render() {\n    return <p>{window.name}</p>\n  }\n}\n`
    expect(findings(inLayer('react'), source)).toEqual(['no-window-in-ssr:7'])
    // To Vue it is a method like any other.
    expect(findings(inLayer('vue'), source)).toEqual(['no-window-in-ssr:4', 'no-window-in-ssr:7'])
  })
})

describe('a listener in onMount', () => {
  const ANY = ['error', 'warn']
  const component = (imports: string, mount: string, beside = ''): string =>
    `import { ${imports} } from '${imports.includes('Destroy') ? 'svelte' : 'solid-js'}'\nexport function Panel(props) {\n  onMount(() => {\n    props.target.addEventListener('resize', props.onResize)\n    ${mount}\n  })\n  ${beside}\n  return <p>text</p>\n}\n`
  const remove = "() => props.target.removeEventListener('resize', props.onResize)"

  it('is right with the cleanup of Solid, in it or beside it', () => {
    expect(rulesOf(inLayer('solid'), component('onCleanup, onMount', `onCleanup(${remove})`), ANY)).toEqual([])
    expect(rulesOf(inLayer('solid'), component('onCleanup, onMount', '', `onCleanup(${remove})`), ANY)).toEqual([])
  })

  it('is right with onDestroy of Svelte beside it', () => {
    expect(rulesOf(inLayer('svelte'), component('onDestroy, onMount', '', `onDestroy(${remove})`), ANY)).toEqual([])
    expect(rulesOf(inLayer('svelte'), component('onDestroy, onMount', `return ${remove}`), ANY)).toEqual([])
  })

  it('is right with onUnmount of Pyreon beside it', () => {
    const source = component('onMount, onUnmount', '', `onUnmount(${remove})`).replace('solid-js', '@pyreon/core')
    expect(rulesOf(project({}), source, ANY)).toEqual([])
  })

  it('is reported without one, also when another component has it', () => {
    const other = `export function Other() {\n  onCleanup(() => {})\n  return <p>other</p>\n}\n`
    expect(rulesOf(inLayer('solid'), component('onCleanup, onMount', '') + other, ANY)).toEqual(['no-missing-cleanup'])
    expect(rulesOf(inLayer('svelte'), component('onDestroy, onMount', ''), ANY)).toEqual(['no-missing-cleanup'])
    expect(rulesOf(project({}), component('onCleanup, onMount', '', `onCleanup(${remove})`).replace('solid-js', '@pyreon/core'), ANY)).toEqual(['no-missing-cleanup'])
  })
})

describe('the advice about a cleanup', () => {
  const source = (from: string): string =>
    `import { onMount } from '${from}'\nexport function Page() {\n  onMount(() => {\n    fetch('/api')\n    addEventListener('scroll', save)\n  })\n  return <p>text</p>\n}\n`
  const advice = (file: string, from: string): string =>
    lintFile(file, source(from), allRules, { rules: { 'pyreon/no-missing-cleanup': 'warn', 'pyreon/require-abort-on-unmount': 'warn' } })
      .diagnostics.map((d) => d.message)
      .join('\n')

  it('names onCleanup in Solid, whose onMount takes no cleanup', () => {
    const text = advice(inLayer('solid'), 'solid-js')
    expect(text).toContain('the component has no `onCleanup`')
    expect(text).toContain('call `onCleanup(() => ac.abort())`')
    expect(text).not.toMatch(/return/)
  })

  it.each([['Svelte', inLayer('svelte'), 'svelte'], ['Pyreon', project({}), '@pyreon/core']])('is to return it in %s', (_name, file, from) => {
    const text = advice(file, from)
    expect(text).toContain('without returning a cleanup function')
    expect(text).toContain('`return () => ac.abort()`')
  })
})

describe('--why-off', () => {
  it('names the layer', () => {
    const config = getPreset('recommended')
    const state = explainRuleState('no-classname', { config, filePath: inLayer('react') })
    expect(state.willRun).toBe(false)
    expect(state.reasons.map((reason) => reason.code)).toEqual(['compat-layer'])
    expect(explainRuleState('no-classname', { config, filePath: inLayer('vue') }).willRun).toBe(true)
    // Here it depends on the file.
    expect(explainRuleState('no-classname', { config, filePath: project({ dependencies: ['react', 'vue'] }) }).willRun).toBe(true)
  })

  it('names the exports that a rule is about', () => {
    const state = explainRuleState('no-peek-in-tracked', { config: getPreset('recommended'), filePath: inLayer('preact') })
    expect(state.willRun).toBe(false)
    expect(state.reasons[0]?.detail).toContain('those that import `effect` or `computed` from Pyreon')
  })

  it('goes by the file when it gets one, as the linter does', () => {
    const PROPS = 'export const Card = ({ title }) => <h2 className="a">{title}</h2>\n'
    const NATIVE = "import { nativeCompat } from '@pyreon/core'\nexport const Card = nativeCompat(({ title }) => <h2 className=\"a\">{title}</h2>)\n"
    const EFFECT = 'effect(async () => { await save(count()) })\n'
    const STORE = 'export function Cart() { const cart = useCartStore(); cart.count.set(1); return null }\n'
    const ofLayers = (): string => project({ dependencies: ['react', 'vue'] })
    const files: [id: string, file: string, source: string, says: string][] = [
      ['no-classname', inLayer('react'), PROPS, 'This file runs on `@pyreon/react-compat`, where what this rule reports is right.'],
      ['no-classname', inLayer('react'), `/** @jsxImportSource @pyreon/core */\n${PROPS}`, ''],
      ['no-classname', project({}), PROPS, ''],
      ['no-classname', project({}), `/** @jsxImportSource @pyreon/react-compat */\n${PROPS}`, 'This file runs on `@pyreon/react-compat`'],
      ['no-classname', ofLayers(), `import { useState } from 'react'\n${PROPS}`, 'This file runs on `@pyreon/react-compat`'],
      ['no-classname', ofLayers(), `import { ref } from 'vue'\n${PROPS}`, ''],
      ['no-props-destructure', inLayer('react'), PROPS, 'None of its components is for `nativeCompat`.'],
      ['no-props-destructure', inLayer('react'), NATIVE, ''],
      ['no-async-effect', inLayer('preact'), `import { effect } from '@preact/signals'\n${EFFECT}`, 'does not import `effect`, `renderEffect` or `computed` from Pyreon.'],
      ['no-async-effect', inLayer('preact'), `import { effect } from '@pyreon/reactivity'\n${EFFECT}`, ''],
      ['no-mutate-store-state', inLayer('react'), STORE, 'the project does not depend on `@pyreon/store`'],
      ['no-mutate-store-state', inLayer('react', '@pyreon/store'), STORE, ''],
    ]
    for (const [id, file, source, says] of files) {
      writeFileSync(file, source)
      const config: LintConfig = { rules: { [`pyreon/${id}`]: 'error' } }
      const { willRun, reasons } = explainRuleState(id, { config, filePath: file })
      expect(reasons.map((reason) => reason.detail).join(), `${id}\n${source}`).toContain(says)
      expect([willRun, reasons.length], `${id}\n${source}`).toEqual([says === '', says === '' ? 0 : 1])
      expect(lintFile(file, source, allRules, config).diagnostics.length > 0, `${id}\n${source}`).toBe(willRun)
    }
  })

  it('says of a project which of its files a rule still checks', () => {
    const said = (id: string, filePath: string): string | undefined => explainRuleState(id, { config: { rules: { [`pyreon/${id}`]: 'error' } }, filePath }).reasons[0]?.detail
    const start = 'This project runs its code on `@pyreon/react-compat`'
    const only = 'The rule checks only the files with `/** @jsxImportSource @pyreon/core */`'
    const app = dirname(inLayer('react'))
    expect(said('no-classname', app)).toBe(`${start}, where what this rule reports is right. ${only}.`)
    expect(said('no-props-destructure', app)).toBe(`${start}, where what this rule reports is right. ${only} and the components for \`nativeCompat\`.`)
    expect(said('no-async-effect', app)).toBe(`${start}. ${only} and those that import \`effect\`, \`renderEffect\` or \`computed\` from Pyreon.`)
    expect(said('no-mutate-store-state', app)).toBe(`${start} and does not depend on \`@pyreon/store\`. ${only}.`)
    expect(said('no-mutate-store-state', dirname(inLayer('react', '@pyreon/store')))).toBeUndefined()
  })

  it('has no such reason for a rule that the config sets by its id', () => {
    for (const id of ['pyreon/no-classname', 'pyreon/no-peek-in-tracked']) {
      const config = resolveLintConfig({ rules: { [id]: 'error' } })
      expect(explainRuleState(id, { config, filePath: inLayer('react') })).toMatchObject({ willRun: true, reasons: [] })
    }
  })

  it('takes the layer of the folder it gets, not of the one above', async () => {
    const above = dirname(dirname(inLayer('vue')))
    const app = join(above, 'app')
    mkdirSync(app)
    writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'app' }))
    writeFileSync(join(app, 'vite.config.ts'), configWith("{ compat: 'react' }"))
    expect(await lintCommand('--why-off', 'pyreon/no-classname', app)).toContain('@pyreon/react-compat')
  })
})
