/** Real source through each compiler backend, for tests of what a page shows. */
import { createRequire } from 'node:module'
import { transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import * as server from '@pyreon/runtime-server'
import { transformSync } from 'esbuild'
import * as dom from '../index'
import { bindPolymorphicText } from '../mount'

export type Target = 'client' | 'server' | 'templates'
/** `signals`: names the file imports and the plugin knows to be signals. */
export type Compile = (source: string, target: Target, signals?: string[]) => string
export type Scope = Record<string, unknown>

/** `@pyreon/vite-plugin` turns `templatizeComponentChildren` on; the bare compiler has it off. */
const javascript =
  (templatizeComponentChildren: boolean): Compile =>
  (source, target, knownSignals = []) =>
    transformJSX_JS(source, 'late.tsx', { ssr: target !== 'client', ssrTemplate: target === 'templates', templatizeComponentChildren, knownSignals }).code

export const backends: [string, Compile][] = [
  ['JavaScript', javascript(true)],
  ['JavaScript, components on the h() path', javascript(false)],
]

try {
  const native = createRequire(import.meta.url)('../../../compiler/native/pyreon-compiler.node') as {
    transformJsx: (source: string, filename: string, ...options: unknown[]) => { code: string }
  }
  backends.push([
    'Rust',
    (source, target, signals = []) =>
      native.transformJsx(source, 'late.tsx', target !== 'client', signals, null, null, target === 'templates', true).code,
  ])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

const IDENT = /^[A-Za-z_$][\w$]*$/
const RUNTIME: Scope = { bindPolymorphicText, _$trackSelectOptions: dom.trackSelectOptions, _$trackVisitorChanges: dom.trackVisitorChanges }

for (const ns of [reactivity, core, server, dom] as Scope[]) {
  for (const [k, v] of Object.entries(ns)) if (IDENT.test(k) && !(k in RUNTIME)) RUNTIME[k] = v
}

/** Compiled code as a function of its scope, which has these names: it gives the component `App`. */
export function loadApp(out: string, names: string[]): (scope: Scope) => () => unknown {
  const js = transformSync(out.replace(/^import[^\n]*\n/gm, ''), {
    loader: 'tsx',
    jsx: 'transform',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
  }).code
  const all = Object.keys(RUNTIME).filter((name) => !names.includes(name))
  const make = new Function(...all, ...names, `${js}\nreturn App`)

  return (scope) => make(...all.map((name) => RUNTIME[name]), ...names.map((name) => scope[name])) as () => unknown
}

/** The component `App` of compiled code, with the runtime and `scope` around it. */
export const evalApp = (out: string, scope: Scope): (() => unknown) => loadApp(out, Object.keys(scope))(scope)
