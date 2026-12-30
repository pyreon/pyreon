import { transformJSX, transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import type { ComponentFn } from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import * as dom from '@pyreon/runtime-dom'
import * as server from '@pyreon/runtime-server'
import { render } from '@pyreon/ui-core'
import { transformSync } from 'esbuild'
import { Element, Iterator, List, Overlay, Text, Util } from '../index'

export type Scope = Record<string, unknown>
/** With `h()`, or compiled for the browser or the server. `JS`: by the JavaScript half of the compiler. */
export type Written = 'h()' | 'client' | 'server' | 'client, JS' | 'server, JS'

/** The imports of compiled code as constants: `import { a as b }` is `const b = a`, any other name is in scope already. */
const bindImports = (code: string): string =>
  code.replace(/^import\s(.*)$/gm, (_line, names: string) => [...names.matchAll(/(\w+) as ([\w$]+)/g)].map(([, from, to]) => `const ${to} = ${from};`).join(' '))

/** `const App = …` as it runs: written with `h()`, or compiled for the browser or for the server. */
export const compile = (source: string, scope: Scope, written: Written): ComponentFn => {
  const onServer = written.startsWith('server')
  const compiler = written.endsWith('JS') ? transformJSX_JS : transformJSX
  const code = written === 'h()' ? source : bindImports(compiler(source, 'case.tsx', onServer ? { ssr: true, ssrTemplate: true } : {}).code)
  const { code: body } = transformSync(code, { loader: 'tsx', jsx: 'transform', jsxFactory: 'h', jsxFragment: 'Fragment' })
  const runtime = { ...reactivity, ...(onServer ? server : dom), ...core, Element, Iterator, List, Overlay, render, Text, Util, ...scope }

  return new Function(...Object.keys(runtime), `${body}\nreturn App`)(...Object.values(runtime)) as ComponentFn
}

/** The HTML of a page as elements. */
export const page = (html: string): HTMLElement => {
  const root = document.createElement('div')
  root.innerHTML = html

  return root
}
