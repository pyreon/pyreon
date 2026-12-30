/**
 * A project with `pyreon({ compat })` in its Vite config: Atlas runs its
 * components on the layer that the app runs them on.
 *
 * What is asserted is the text on the page, before and after a click. That a
 * component mounts says little: without the layer a `vue` import that is not
 * installed gives an empty module, and the component still mounts.
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { withSilent } from '@pyreon/reactivity'
import { afterAll, describe, expect, it } from 'vitest'
import type { ComponentRef } from '../../core'
import { checkSsrParity } from '../../plugins/ssr-parity'
import { ensureDom } from '../../verify/dom'
import { type MountRuntime, mountScenario } from '../../verify/harness'
import { createModuleLoader, loadRuntime } from '../load'
import { projectAlias } from '../project-alias'

const PACKAGES = resolve(import.meta.dirname, '../../../..')

const LINKED = {
  core: '../core/core',
  reactivity: '../core/reactivity',
  'runtime-dom': '../core/runtime-dom',
  'runtime-server': '../core/runtime-server',
  'vite-plugin': 'vite-plugin',
}

/** A counter with a value from a provider around it, written as the users of each framework write it. */
const COUNTER = {
  react: `import { createContext, useContext, useState } from 'react'
const Unit = createContext('none')
export const Provider = ({ children }) => <Unit.Provider value="tasks">{children}</Unit.Provider>
export function Counter({ label }) {
  const [count, setCount] = useState(0)
  const unit = useContext(Unit)
  return <button className="counter" onClick={() => setCount(count + 1)}>{label}: {count} {unit}</button>
}
`,
  preact: `import { createContext } from 'preact'
import { useContext, useState } from 'preact/hooks'
const Unit = createContext('none')
export const Provider = ({ children }) => <Unit.Provider value="tasks">{children}</Unit.Provider>
export function Counter({ label }) {
  const [count, setCount] = useState(0)
  const unit = useContext(Unit)
  return <button className="counter" onClick={() => setCount(count + 1)}>{label}: {count} {unit}</button>
}
`,
  vue: `import { inject, provide, ref } from 'vue'
export const Provider = (props) => {
  provide('unit', 'tasks')
  return <>{props.children}</>
}
export function Counter(props) {
  const count = ref(0)
  const unit = inject('unit', 'none')
  return <button class="counter" onClick={() => count.value++}>{props.label}: {count.value} {unit}</button>
}
`,
  solid: `import { createContext, createSignal, useContext } from 'solid-js'
const Unit = createContext('none')
export const Provider = (props) => <Unit.Provider value="tasks">{props.children}</Unit.Provider>
export function Counter(props) {
  const [count, setCount] = createSignal(0)
  const unit = useContext(Unit)
  return <button class="counter" onClick={() => setCount(count() + 1)}>{props.label}: {count()} {unit}</button>
}
`,
  svelte: `import { getContext, setContext } from 'svelte'
import { writable } from 'svelte/store'
const count = writable(0)
export const Provider = (props) => {
  setContext('unit', 'tasks')
  return <>{props.children}</>
}
export function Counter(props) {
  let shown = 0
  count.subscribe((value) => (shown = value))
  const unit = getContext('unit') ?? 'none'
  return <button class="counter" onClick={() => count.update((n) => n + 1)}>{props.label}: {shown} {unit}</button>
}
`,
} as const

type Layer = keyof typeof COUNTER

const roots: string[] = []
const closers: (() => Promise<void>)[] = []

afterAll(async () => {
  for (const close of closers) await close().catch(() => {})
  for (const dir of roots) rmSync(dir, { recursive: true, force: true })
})

/** An app as an install has it, with `options` in its Vite config. */
function project(options: string, source: string, layer?: Layer): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'atlas-compat-')))
  roots.push(root)
  mkdirSync(join(root, 'node_modules/@pyreon'), { recursive: true })
  mkdirSync(join(root, 'src'))
  const linked = { ...LINKED, ...(layer ? { [`${layer}-compat`]: `${layer}-compat` } : {}) }
  for (const [name, dir] of Object.entries(linked)) symlinkSync(join(PACKAGES, dir), join(root, 'node_modules/@pyreon', name))
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'my-app', private: true, type: 'module' }))
  writeFileSync(
    join(root, 'vite.config.ts'),
    `import pyreon from '@pyreon/vite-plugin'\n\nconst options = ${options}\nexport default { plugins: [[pyreon(options)], false] }\n`,
  )
  writeFileSync(join(root, 'src/Counter.tsx'), source)

  return root
}

/** The project's components and its framework, loaded as `atlas scan` loads them. */
async function load(root: string): Promise<{ module: Record<string, unknown>; runtime: MountRuntime }> {
  const { alias, compat } = await projectAlias(root)
  const loader = await createModuleLoader(root, new Map(), alias, compat)
  closers.push(loader.close)
  // Vitest holds the framework from `src/`, the project brings the one from `lib/`.
  const runtime = await withSilent(() => loadRuntime(loader))
  const module = await withSilent(() => loader.load(join(root, 'src/Counter.tsx')))

  return { module, runtime: runtime! }
}

describe.each(Object.keys(COUNTER) as Layer[])('a component of a %s app', (layer) => {
  it('shows what it shows in the app, and follows a click', async () => {
    const root = project(`{ compat: '${layer}' }`, COUNTER[layer], layer)
    // Before the framework loads: it looks once whether there is a document.
    const dom = await ensureDom()
    if (!dom.ok) throw new Error(dom.reason)
    try {
      const { module, runtime } = await load(root)
      const Counter = module.Counter as ComponentRef
      const Provider = module.Provider as ComponentRef
      const mounted = mountScenario(dom.env, runtime, Counter, { label: 'Open' }, Provider)
      const text = () => mounted.container.textContent
      expect(mounted.errors).toEqual([])
      expect(text()).toBe('Open: 0 tasks')
      mounted.click(mounted.interactives()[0]!)
      await expect.poll(text).toBe('Open: 1 tasks')
      mounted.dispose()
      expect(mounted.errors).toEqual([])

      const boxes = [document.createElement('div'), document.createElement('div')] as const
      expect(await checkSsrParity(runtime, Counter, { label: 'Open' }, ...boxes, Provider)).toMatchObject({ status: 'pass' })
    } finally {
      dom.env.teardown()
    }
  })
})

describe('the compat layer in the Vite config', () => {
  it('is none for a plain Pyreon project', async () => {
    const root = project('{}', 'export const Counter = () => <p>plain</p>\n')
    expect(await projectAlias(root)).toEqual({ alias: [] })
    const { module, runtime } = await load(root)
    const Counter = module.Counter as ComponentRef
    expect(runtime.appComponent?.(Counter)).toBe(Counter)
  })

  it('is read when the config computes it', async () => {
    const root = project(`process.env.NO_SUCH_VARIABLE ? {} : { ['com' + 'pat']: 'vue' }`, COUNTER.vue, 'vue')
    expect(await projectAlias(root)).toEqual({ alias: [], compat: 'vue' })
  })

  it('is named when the config does not load', async () => {
    const root = project(`missing()`, COUNTER.vue, 'vue')
    const { warning, compat } = await projectAlias(root)
    expect(compat).toBeUndefined()
    expect(warning).toContain('pyreon({ compat })')
  })
})
