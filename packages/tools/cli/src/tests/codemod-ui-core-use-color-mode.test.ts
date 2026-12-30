/**
 * `ui-core-use-color-mode`: `useMode()` → `useColorMode()()`, with the import
 * from `@pyreon/core`. A call that runs when no component is active is not
 * rewritten but reported with file and line.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CODEMODS, runCodemods, selectCodemods } from '../codemods'
import { syntaxErrors } from '../codemods/syntax'
import { uiCoreUseColorMode } from '../codemods/ui-core-use-color-mode'
import { upgrade } from '../upgrade'

const run = (src: string, path = 'a.tsx') => uiCoreUseColorMode.transform(src, path)
const byHand = (src: string, path = 'a.tsx') => (uiCoreUseColorMode.byHand?.(src, path) ?? []).map((s) => `${s.line}: ${s.message}`)
const UI = `import { useMode } from '@pyreon/ui-core'\n`
const CORE = `import { useColorMode } from '@pyreon/core'\n`

const dirs: string[] = []

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
  vi.restoreAllMocks()
})

describe('the rewrite', () => {
  it('takes the body of a component, its JSX, and the functions given to effect and onMount', () => {
    const file = (imports: string, call: string) => `import { effect } from '@pyreon/reactivity'
${imports}
const Badge = (props) => {
  const now = ${call}
  effect(() => log(${call}))
  onMount(function () { log(${call}) })
  if (${call} === 'dark') log(now)
  return (
    <b class={\`badge-\${${call}}\`} title={() => ${call}}>
      {${call}}
      {() => ${call} === 'dark' ? now : props.x}
      <Panel mode={${call}} />
      <For each={props.rows} by={(r) => r.id}>{(r) => <i>{() => ${call} + r.id}</i>}</For>
    </b>
  )
}
export default function Page() { return <Badge mode={${call}} /> }
`
    const before = file(`import { onMount } from '@pyreon/core'\nimport { useMode } from '@pyreon/ui-core'`, 'useMode()')
    expect(run(before)).toBe(file(`import { onMount, useColorMode } from '@pyreon/core'`, 'useColorMode()()'))
    expect(byHand(before)).toEqual([])
  })

  it.each([
    ['the only name', UI, CORE],
    ['first', `import { useMode, init, PyreonUI } from '@pyreon/ui-core'\n`, `${CORE}import { init, PyreonUI } from '@pyreon/ui-core'\n`],
    ['in the middle', `import { PyreonUI, useMode, init } from '@pyreon/meta'\n`, `${CORE}import { PyreonUI, init } from '@pyreon/meta'\n`],
    ['last', `import { PyreonUI, useMode } from "@pyreon/ui-core";\n`, `import { useColorMode } from "@pyreon/core";\nimport { PyreonUI } from "@pyreon/ui-core";\n`],
    ['with a core import', `import { h, type VNode } from '@pyreon/core'\n${UI}`, `import { h, type VNode, useColorMode } from '@pyreon/core'\n`],
    ['with useColorMode there', `${CORE}${UI}`, CORE],
    ['with a type-only core import', `import type { VNode } from '@pyreon/core'\n${UI}`, `import type { VNode } from '@pyreon/core'\n${CORE}`],
    ['with a default import', `import Provider, { useMode } from '@pyreon/ui-core'\n`, `${CORE}import Provider from '@pyreon/ui-core'\n`],
    ['after a comment', `// theme\n${UI}`, `// theme\n${CORE}`],
    ['with CRLF', `import { useMode } from '@pyreon/ui-core'\r\n`, `import { useColorMode } from '@pyreon/core'\r\n`],
    [
      'on lines with comments',
      `import {\n  PyreonUI, // the provider\n  useMode, // the mode\n  init, // the start\n} from '@pyreon/ui-core'\n`,
      `${CORE}import {\n  PyreonUI, // the provider\n  init, // the start\n} from '@pyreon/ui-core'\n`,
    ],
    [
      'on the last line, with comments',
      `import {\n  PyreonUI, // the provider\n  useMode // the mode\n} from '@pyreon/ui-core'\n`,
      `${CORE}import {\n  PyreonUI, // the provider\n} from '@pyreon/ui-core'\n`,
    ],
    ['with comments on one line', `import { /* a */ useMode, /* b */ PyreonUI } from '@pyreon/ui-core'\n`, `${CORE}import { /* a */  /* b */ PyreonUI } from '@pyreon/ui-core'\n`],
    ['last, behind a comment', `import { PyreonUI, /* c */ useMode } from '@pyreon/ui-core'\n`, `${CORE}import { PyreonUI, /* c */  } from '@pyreon/ui-core'\n`],
  ])('moves the import: %s', (_name, before, after) => {
    const eol = before.endsWith('\r\n') ? '\r\n' : '\n'
    expect(run(`${before}const A = () => useMode()${eol}`)).toBe(`${after}const A = () => useColorMode()()${eol}`)
  })

  it('takes out an import that nothing uses', () => {
    expect(run(`import { PyreonUI, useMode } from '@pyreon/ui-core'\nexport const A = () => <PyreonUI />\n`)).toBe(
      `import { PyreonUI } from '@pyreon/ui-core'\nexport const A = () => <PyreonUI />\n`,
    )
  })

  it('is idempotent, and leaves other names, other packages and comments alone', () => {
    expect(run(run(`${UI}const A = () => useMode()\n`)!)).toBeNull()
    for (const src of [
      `import { useMode } from './mode'\nimport { PyreonUI } from '@pyreon/ui-core'\nconst A = () => useMode()\n`,
      `import { PyreonUI } from '@pyreon/ui-core'\nconst a = { useMode: 1 }\nthing.useMode()\n`,
    ]) {
      expect(run(src)).toBeNull()
      expect(byHand(src)).toEqual([])
    }
  })
})

describe('what it reports and does not change', () => {
  const inComponent = (code: string) => `import { computed, effect } from '@pyreon/reactivity'; import { onMount } from '@pyreon/core'\n${UI}const A = (props) => {\n${code}\n}\n`

  it.each([
    ['a handler', `return <b onClick={() => log(useMode())} />`],
    ['a handler built from the mode', `return <b onClick={useMode() === 'dark' ? a : b} />`],
    ['a wrapped handler', `return <b onClick={throttle(() => log(useMode()))} />`],
    ['a handler behind a condition', `return <b onClick={props.on ? () => log(useMode()) : undefined} />`],
    ['a handler with a cast', `return <b onClick={(() => log(useMode())) as any} />`],
    ['a handler with a name', `const save = () => log(useMode()); return <b onClick={save} />`],
    ['a helper', `const read = () => useMode(); return <b>{() => read()}</b>`],
    ['a function declaration', `function save() { log(useMode()) }`],
    ['handlers in an object', `return make({ onSave: () => useMode() })`],
    ['a method', `return make({ onSave() { return useMode() } })`],
    ['handlers that are spread', `return <b {...{ onClick: () => log(useMode()) }} />`],
    ['a function given to a component', `return <Tabs format={() => useMode()} />`],
    ['a ref', `return <b ref={() => log(useMode())} />`],
    ['an assigned handler', `onMount(() => { el.onclick = () => log(useMode()) })`],
    ['a cleanup', `onMount(() => () => log(useMode()))`],
    ['a timer', `setTimeout(() => log(useMode()), 10)`],
    ['a listener hook', `useEventListener('click', () => log(useMode()))`],
    ['a mutation', `useMutation({ mutationFn: () => log(useMode()) })`],
    ['a promise callback', `load().then(() => useMode())`],
    ['a computed, which may be read first in a handler', `const dark = computed(() => useMode() === 'dark'); return <b onClick={() => log(dark())} />`],
    ['an effect in a handler', `return <b onClick={() => { effect(() => log(useMode())) }} />`],
    ['an effect of another package', `const { effect: other } = lib; other(() => log(useMode()))`],
    ['an async function', `const go = async () => { await load(); log(useMode()) }`],
    ['a class', `return new (class { mode = useMode() })()`],
    ['an optional call', `return <b>{() => useMode?.()}</b>`],
    ['a call with a comment', `return <b>{() => useMode(/* now */)}</b>`],
    ['a value', `return <C mode={useMode} />`],
    ['a value in an object', `return make({ useMode })`],
  ])('%s', (_name, code) => {
    expect(run(inComponent(code))).toBeNull()
    expect(byHand(inComponent(code))).toEqual([expect.stringMatching(/^4: useMode .*useColorMode\(\)/)])
  })

  it.each([
    ['at module level', `${UI}const m = useMode()\n`, [2]],
    ['in a hook', `${UI}export function useIsDark() { return useMode() === 'dark' }\n`, [2]],
    ['in an async component', `${UI}const A = async () => { await x(); return useMode() }\n`, [2]],
    ['in a component that is also called', `${UI}const A = () => useMode()\nlog(A())\n`, [2]],
    ['in a component that is also a handler', `${UI}const Save = () => put(useMode())\nconst B = () => <b onClick={Save} />\n`, [2]],
    ['a default value', `${UI}const A = (p, m = useMode()) => m\n`, [2]],
    ['exports', `${UI}export { useMode }\nexport default useMode\n`, [2, 3]],
    ['a re-export', `export { PyreonUI, useMode as mode } from '@pyreon/ui-core'\n`, [1]],
    ['a type', `${UI}type M = ReturnType<typeof useMode>\n`, [2]],
    ['a type import', `import type { useMode } from '@pyreon/ui-core'\n`, [1]],
    ['another name', `import { useMode as um } from '@pyreon/ui-core'\nconst A = () => um()\n`, [1, 2]],
    ['a second import', `${UI}import { useMode as other } from '@pyreon/meta'\nconst A = () => useMode()\nconst B = () => other()\n`, [1, 2, 3, 4]],
    ['a second specifier', `import { useMode, useMode as other } from '@pyreon/ui-core'\nconst A = () => useMode() + other()\n`, [1, 2]],
    ['a namespace', `import * as ui from '@pyreon/ui-core'\nconst A = () => ui.useMode()\n`, [2]],
    ['a namespace by string', `import * as ui from '@pyreon/ui-core'\nconst A = () => ui['useMode']()\n`, [2]],
    ['a namespace taken apart', `import * as ui from '@pyreon/ui-core'\nconst { useMode } = ui\nconst A = () => useMode()\n`, [2, 3]],
    ['import()', `const load = async () => {\n  const { useMode } = await import('@pyreon/ui-core')\n}\n`, [2]],
    ['require', `const { useMode } = require('@pyreon/ui-core')\n`, [1]],
    ['a mock', `${UI}vi.mock('@pyreon/ui-core', () => ({\n  useMode: () => 'dark',\n}))\nconst A = () => useMode()\n`, [1, 3, 5]],
    ['a module augmentation', `declare module '@pyreon/ui-core' {\n  function useMode(): string\n}\n`, [2]],
    ['a parameter with its name', `${UI}const A = () => useMode()\nconst B = (useMode) => useMode()\n`, [1, 2, 3]],
    ['another useColorMode', `import { useColorMode } from './mine'\n${UI}const A = () => useMode()\n`, [2, 3]],
    ['an alias that would be shadowed', `import { useColorMode as mode } from '@pyreon/core'\n${UI}const A = () => { const mode = useMode(); return mode }\n`, [2, 3]],
  ])('%s', (_name, src, lines) => {
    expect(run(src)).toBeNull()
    expect(byHand(src).map((step) => Number.parseInt(step))).toEqual(lines)
  })

  it('a declaration file', () => {
    expect(byHand(`declare module '@pyreon/ui-core' {\n  function useMode(): string\n}\n`, 'ui.d.ts')).toHaveLength(1)
  })

  it('rewrites the sure calls of a file and keeps the import for the rest', () => {
    const src = `import { PyreonUI, useMode } from '@pyreon/ui-core'\nconst A = () => <b onClick={() => useMode()}>{() => useMode()}</b>\n`
    expect(run(src)).toBe(
      `${CORE}import { PyreonUI, useMode } from '@pyreon/ui-core'\nconst A = () => <b onClick={() => useMode()}>{() => useColorMode()()}</b>\n`,
    )
    expect(run(run(src)!)).toBeNull()
  })
})

/** Sources of the review of this codemod: what the import becomes, or the lines that are listed. */
describe('the reviewed sources', () => {
  const A = `export const A = () => useMode()\n`
  const SAVE = `${UI}const Save = () => put(useMode())\n`

  it('imports', () => {
    const table: [before: string, after: string][] = [
      [`import { PyreonUI, // the provider\n  useMode } from '@pyreon/ui-core'`, `import { PyreonUI, // the provider\n   } from '@pyreon/ui-core'`],
      [`import { PyreonUI, // the provider\n  useMode, init } from '@pyreon/ui-core'`, `import { PyreonUI, // the provider\n   init } from '@pyreon/ui-core'`],
      [`import { useMode /* the mode */, PyreonUI } from '@pyreon/ui-core'`, `import {  /* the mode */ PyreonUI } from '@pyreon/ui-core'`],
      [`import {\n  useMode /* the mode */,\n  PyreonUI,\n} from '@pyreon/ui-core'`, `import {\n   /* the mode */\n  PyreonUI,\n} from '@pyreon/ui-core'`],
      [`import {\n  useMode // the mode\n  , PyreonUI\n} from '@pyreon/ui-core'`, `import {\n   // the mode\n   PyreonUI\n} from '@pyreon/ui-core'`],
      [`import { PyreonUI /* a, b */, useMode } from '@pyreon/ui-core'`, `import { PyreonUI /* a, b */,  } from '@pyreon/ui-core'`],
      [`import {\n  PyreonUI, // provider, theme\n  init, useMode } from '@pyreon/ui-core'`, `import {\n  PyreonUI, // provider, theme\n  init } from '@pyreon/ui-core'`],
      [`import {\n  PyreonUI\n  , useMode\n} from '@pyreon/ui-core'`, `import {\n  PyreonUI\n} from '@pyreon/ui-core'`],
      [`import {\n  PyreonUI\n  , useMode\n  , init\n} from '@pyreon/ui-core'`, `import {\n  PyreonUI\n  , init\n} from '@pyreon/ui-core'`],
      [`import {\n  PyreonUI,\n  useMode, /* the\n  mode */\n  init,\n} from '@pyreon/ui-core'`, `import {\n  PyreonUI,\n   /* the\n  mode */\n  init,\n} from '@pyreon/ui-core'`],
      [`import {\n  init,\n  PyreonUI, useMode,\n} from '@pyreon/ui-core'`, `import {\n  init,\n  PyreonUI,\n} from '@pyreon/ui-core'`],
      [`import {\n  PyreonUI, // p\n  useMode} from '@pyreon/ui-core'`, `import {\n  PyreonUI, // p\n  } from '@pyreon/ui-core'`],
      [`import UI, /* x */ { useMode } from '@pyreon/ui-core'`, `import UI from '@pyreon/ui-core'`],
      [`import UI, // x\n { useMode } from '@pyreon/ui-core'`, `import UI from '@pyreon/ui-core'`],
      [`import {\n  PyreonUI,\n  // the mode\n  useMode,\n  init,\n} from '@pyreon/ui-core'`, `import {\n  PyreonUI,\n  // the mode\n  init,\n} from '@pyreon/ui-core'`],
      [`import { PyreonUI, useMode } from '@pyreon/ui-core' with { x: 'y' }`, `import { PyreonUI } from '@pyreon/ui-core' with { x: 'y' }`],
    ]
    expect(table.map(([before]) => run(`${before}\n${A}`))).toEqual(table.map(([, after]) => `${CORE}${after}\nexport const A = () => useColorMode()()\n`))
    // The import from core may be there, with a comment or on several lines.
    expect(run(`import { h /* x */, } from '@pyreon/core'\n${UI}${A}`)).toContain(`import { h, useColorMode /* x */, } from '@pyreon/core'`)
    expect(run(`import {\n  h,\n  onMount,\n} from '@pyreon/core'\n${UI}${A}`)).toContain(`import {\n  h,\n  onMount, useColorMode,\n} from '@pyreon/core'`)
  })

  it('calls', () => {
    const REWRITTEN = 'rewritten'
    const setup = (name: string, from: string, call: string) => `import { ${name} } from '${from}'\n${UI}export const A = () => { ${call}; return <b/> }\n`
    const jsx = (code: string) => `${UI}export const A = () => ${code}\n`
    const table: [source: string, want: number[] | typeof REWRITTEN, path?: string][] = [
      // A function with a component's name, used as something else.
      ...[
        `export const A = () => { setTimeout(Save, 10); return <b/> }`,
        `export const A = () => { onMount(() => el.addEventListener('x', Save)); return <b/> }`,
        `export const A = () => { onMount(() => { el.onclick = Save }); return <b/> }`,
        `export const A = (p) => <b onClick={p.on ? Save : undefined}/>`,
        `export const A = (p) => <b onClick={throttle(Save)}/>`,
        `export const A = (p) => <b onClick={Save as any}/>`,
        `export const A = (p) => <b ref={Save}/>`,
        `export const A = () => <b onClick={() => (Save)()}/>`,
        `export const A = () => <b onClick={() => Save!()}/>`,
        `export const A = () => <b onClick={() => Save.call(null)}/>`,
        `export const A = () => { useHotkey('mod+s', Save); return <b/> }`,
        `export const actions = [Save]`,
        `const save = Save\nexport const A = () => <b onClick={save}/>`,
        `export const A = () => <Form submit={Save}/>`,
        `const Theme = {}\nTheme.get = Save\nexport { Theme }`,
        `const h = (run) => run()\nh(Save)`,
      ].map((use): [string, number[]] => [`${SAVE}${use}\n`, [2]]),
      [`${UI}function Store() { this.mode = useMode() }\nexport const A = () => <b onClick={() => put(new Store())}/>\n`, [2]],
      // Used as a component only.
      [`${SAVE}export const A = () => <Save></Save>\n`, REWRITTEN],
      [`${SAVE}export { Save as Button }\nexport default Save\n`, REWRITTEN],
      [`${SAVE}export const routes = [{ path: '/', component: Save }]\n`, REWRITTEN],
      [`import { h } from '@pyreon/core'\nimport { mount } from '@pyreon/runtime-dom'\n${SAVE}mount(h(Save, null), el)\nmount(Save, el)\n`, REWRITTEN],
      // JSX: only a plain lower-case tag is an element.
      [jsx(`<form.Field validate={() => useMode() === 'dark'} />`), [2]],
      [jsx(`<motion.div format={() => useMode()} />`), [2]],
      [jsx(`<C children={() => useMode()} />`), [2]],
      [jsx(`<T OnClose={() => put(useMode())} />`), [2]],
      [jsx(`<b on:click={() => put(useMode())} />`), [2]],
      [jsx(`<b onclick={() => put(useMode())} />`), [2]],
      [jsx(`<b children={() => useMode()} />`), REWRITTEN],
      [jsx(`<b innerHTML={() => useMode()} />`), REWRITTEN],
      [jsx(`<>{() => useMode()}</>`), REWRITTEN],
      [jsx(`<b>{...list(useMode())}</b>`), REWRITTEN],
      [jsx(`<Menu>{(close) => <b>{useMode()}</b>}</Menu>`), REWRITTEN],
      // `effect` and `onMount`, by the package they come from. `computed` is lazy.
      [setup('effect', '@pyreon/reactivity', `effect(() => put(useMode()))`), REWRITTEN],
      [setup('effect', '@pyreon/store', `effect(() => put(useMode()))`), REWRITTEN],
      [setup('effect as fx', '@pyreon/reactivity', `fx(() => put(useMode()))`), REWRITTEN],
      [setup('onMount', '@pyreon/core', `onMount(() => put(useMode()))`), REWRITTEN],
      [setup('computed', '@pyreon/reactivity', `const m = computed(() => useMode())`), [3]],
      [setup('computed', '@pyreon/vue-compat', `const m = computed(() => useMode())`), [3]],
      [setup('effect', '@pyreon/preact-compat/signals', `effect(() => put(useMode()))`), [3]],
      [setup('onMount', '@pyreon/solid-compat', `onMount(() => put(useMode()))`), [3]],
      [setup('onMount', '@pyreon/svelte-compat', `onMount(() => put(useMode()))`), [3]],
      [setup('signal as effect', '@pyreon/reactivity', `effect(() => put(useMode()))`), [3]],
      [setup('effect', '@pyreon/reactivity', `load().then(() => { effect(() => put(useMode())) })`), [3]],
      [setup('lib as r', '@pyreon/reactivity', `r.effect(() => put(useMode()))`), [3]],
      // All of ui-core passed on: one line at the export, also without the name.
      [`export * from '@pyreon/ui-core'\n`, [1], 'ui.ts'],
      [`export * as ui from '@pyreon/meta'\n`, [1], 'ui.ts'],
      [`import * as ui from '@pyreon/ui-core'\nexport { ui }\n`, [2], 'ui.ts'],
      [`import * as ui from '@pyreon/ui-core'\nexport default ui\n`, [2], 'ui.ts'],
      [`import * as ui from '@pyreon/ui-core'\nexport const A = () => <ui.PyreonUI />\n`, []],
      [`export * from '@pyreon/ui-core'\nimport { useMode } from './ui'\n${A}`, [1]],
      [`import * as ui from '@pyreon/ui-core'\nexport const all = ui\nexport const more = { ...ui }\n`, [2, 3], 'ui.ts'],
      // Components without a capital: zero's `layout`, and the default export of a route.
      [`${UI}export function layout() { return <b>{useMode()}</b> }\n`, REWRITTEN, 'src/routes/(app)/_layout.tsx'],
      [`${UI}export const layout = () => <b>{useMode()}</b>\n`, REWRITTEN, 'src/routes/_layout.tsx'],
      [`${UI}export function layout() { return <b>{useMode()}</b> }\n`, [2], 'src/grid.tsx'],
      [`${UI}export function layout() { return <b>{useMode()}</b> }\nlayout()\n`, [2], 'src/routes/_layout.tsx'],
      [`${UI}export const A = () => { const layout = () => useMode(); return <b>{layout()}</b> }\n`, [2], 'src/routes/_layout.tsx'],
      [`${UI}export default () => <b>{useMode()}</b>\n`, REWRITTEN, 'src/routes/users/[id].tsx'],
      [`${UI}export default function () { return <b>{useMode()}</b> }\n`, REWRITTEN, 'src/routes/index.tsx'],
      [`${UI}export default () => <b>{useMode()}</b>\n`, [2], 'src/list.tsx'],
      [`${UI}export default () => useMode()\n`, [2], 'src/routes/api/mode.ts'],
      [`${UI}export default () => useMode()\n`, [2], 'src/routes/_middleware.tsx'],
      // Other places and files.
      [`import ui = require('@pyreon/ui-core')\nexport const A = () => ui.useMode()\n`, [2], 'a.ts'],
      [`type M = import('@pyreon/ui-core').useMode\n`, [1], 'a.ts'],
      [`import { 'useMode' as useMode } from '@pyreon/ui-core'\n${A}`, REWRITTEN],
      [jsx(`<b>{() => useMode()}</b>`), REWRITTEN, 'a.mjs'],
      [`${UI}${A}`, REWRITTEN, 'a.cts'],
      [`${UI}export function* A() { yield useMode() }\n`, [2]],
      [`${UI}@dec(useMode())\nexport class A {}\n`, [2]],
      [`${UI}enum M { A = useMode() as any }\n`, [2]],
      [jsx(`{ const o = { a: x.useMode() }; return <b>{useMode()}</b> }`), REWRITTEN],
      [jsx(`{ const s = { m: useMode() } satisfies X; return <b>{s.m}</b> }`), REWRITTEN],
      [jsx(`{ if (useMode() === 'dark') return <i/>; return <b/> }`), REWRITTEN],
    ]
    const got = table.map(([source, , path]) => (run(source, path) === null ? byHand(source, path).map((step) => Number.parseInt(step)) : REWRITTEN))
    expect(got).toEqual(table.map(([, want]) => want))
  })
})

/** Every layout of an import, with comments in every gap: the other names stay, and the file parses. */
it.each([7, 8, 9, 10])('takes the name out of any import, seed %i', (start) => {
  let seed = start
  const random = (n: number) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff

    return (seed >> 8) % n
  }
  const GAPS = ['', ' ', '\n  ', ' /* a, b */ ', ' // c, d\n  ', '\n  // e\n  ', ' /* f */', '\r\n  ']
  const gap = () => GAPS[random(GAPS.length)]!
  const names = (source: string) => {
    if (syntaxErrors(ts, 'a.tsx', source).length > 0) return 'does not parse'
    const from = ts.createSourceFile('a.tsx', source, ts.ScriptTarget.ESNext).statements.find(
      (st): st is ts.ImportDeclaration => ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier) && st.moduleSpecifier.text === '@pyreon/ui-core',
    )
    const named = from?.importClause?.namedBindings

    return named && ts.isNamedImports(named) ? named.elements.map((el) => el.name.text).join() : ''
  }
  const wrong: string[] = []
  for (let i = 0; i < 500; i++) {
    const others = ['PyreonUI', 'init', 'enrichTheme'].slice(0, 1 + random(3))
    const all = others.toSpliced(random(others.length + 1), 0, 'useMode')
    const list = all.map((name, k) => `${name}${gap()}${k < all.length - 1 || random(2) === 1 ? `,${gap()}` : ''}`).join('')
    const source = `import {${gap()}${list}} from '@pyreon/ui-core'\nexport const A = () => useMode()\n`
    if (names(run(source) ?? '') !== others.join()) wrong.push(source)
  }
  expect(wrong).toEqual([])
})

describe('pyreon upgrade', () => {
  const FILE = `import { PyreonUI, useMode } from '@pyreon/ui-core'\nconst A = () => <b onClick={() => useMode()}>{() => useMode()}</b>\n`

  const project = () => {
    const d = mkdtempSync(join(tmpdir(), 'pyreon-use-mode-'))
    dirs.push(d)
    writeFileSync(join(d, 'package.json'), JSON.stringify({ dependencies: { '@pyreon/ui-core': '^0.59.0' } }))
    writeFileSync(join(d, 'a.tsx'), FILE)

    return d
  }
  // 2: something is left to do by hand.
  const output = (options: Parameters<typeof upgrade>[0], exitCode = 2) => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    expect(upgrade({ to: '0.60.0', ...options })).toBe(exitCode)

    return log.mock.calls.map((c) => String(c[0])).join('\n')
  }

  it('is registered for an upgrade that crosses 0.60.0', () => {
    expect(CODEMODS).toContain(uiCoreUseColorMode)
    expect(selectCodemods('0.59.1', '0.60.0')).toContain(uiCoreUseColorMode)
  })

  it('lists the steps by hand with the line of the file as it is on disk', () => {
    const d = project()
    expect(output({ cwd: d })).toContain('a.tsx:2: useMode is read for a handler')
    expect(readFileSync(join(d, 'a.tsx'), 'utf-8')).toBe(FILE)
    vi.restoreAllMocks()
    // The new import is a line of its own, so the call moved down.
    expect(output({ cwd: d, write: true })).toContain('a.tsx:3: useMode is read for a handler')
    expect(readFileSync(join(d, 'a.tsx'), 'utf-8').split('\n')[2]).toContain('onClick={() => useMode()}')
  })

  it('says what changes without a provider, only when it found something', () => {
    const d = project()
    expect(output({ cwd: d })).toMatch(/note \(ui-core-use-color-mode\): Without a provider.*differ from the server's HTML/)
    vi.restoreAllMocks()
    writeFileSync(join(d, 'a.tsx'), 'export const a = 1\n')
    expect(output({ cwd: d }, 0)).not.toContain('note (')
  })

  it('writes nothing when the result would not parse, and lists the file', () => {
    const d = project()
    const breaks = { ...uiCoreUseColorMode, transform: () => 'import {' }
    for (const isWritten of [false, true]) {
      const [result] = runCodemods(d, [breaks], { isWritten })
      expect(result?.files).toEqual([])
      expect(result?.byHand).toEqual([
        { path: 'a.tsx', line: 1, message: expect.stringContaining('the rewritten file would not parse') },
        { path: 'a.tsx', line: 2, message: expect.stringContaining('is read for a handler') },
      ])
    }
    // A file that did not parse before stays, and says so.
    writeFileSync(join(d, 'a.tsx'), 'import {{')
    expect(runCodemods(d, [breaks])[0]).toMatchObject({ files: [], byHand: [{ path: 'a.tsx', line: 1, message: expect.stringContaining('the file does not parse') }] })
  })

  it('--json has them too', () => {
    const { codemods } = JSON.parse(output({ cwd: project(), json: true })) as { codemods: { id: string; byHand: unknown[] }[] }
    expect(codemods.find((c) => c.id === 'ui-core-use-color-mode')?.byHand).toEqual([
      { path: 'a.tsx', line: 2, message: expect.stringContaining('is read for a handler') },
    ])
  })
})
