/** Pages for the stream tests: compiled as an app compiles them, read as a browser reads them. */
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import { type ComponentFn, h, type VNode } from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import { transformSync } from 'esbuild'
import { type DefaultTreeAdapterTypes, parse } from 'parse5'
import * as server from '../index'
import { renderToStream } from '../index'

type Compile = (code: string, filename: string) => string

export const backends: [string, Compile][] = [
  ['JS', (code, filename) => transformJSX_JS(code, filename, { ssr: true, ssrTemplate: true }).code],
]

try {
  // The in-tree addon, skipped when it is not built (as in `native-equivalence.test.ts`).
  const here = dirname(fileURLToPath(import.meta.url))
  const addon = join(here, '..', '..', '..', 'compiler', 'native', 'pyreon-compiler.node')
  const { transformJsx } = createRequire(import.meta.url)(addon) as {
    transformJsx: (...args: unknown[]) => { code: string }
  }
  // ssr, no known signals, no lens, no collapse, ssrTemplate
  backends.push(['Rust', (code, filename) => transformJsx(code, filename, true, null, false, null, true).code])
} catch {
  // Not built.
}

/** The component `Page` of `source`, as the compiler emits it for a server; without `compile`, as `h()` calls. */
export function pageOf(source: string, compile?: Compile): ComponentFn<Record<string, unknown>> {
  const code = compile ? compile(source, 'page.tsx') : source
  if (compile) expect(code).toMatch(/\b_ssr\(/)
  const js = transformSync(code, { loader: 'jsx', jsxFactory: 'h', format: 'cjs' }).code
  const modules: Record<string, unknown> = {
    '@pyreon/core': core,
    '@pyreon/reactivity': reactivity,
    '@pyreon/runtime-server': server,
  }
  const module = { exports: {} as { Page: ComponentFn<Record<string, unknown>> } }
  new Function('require', 'module', 'exports', 'h', js)((id: string) => modules[id], module, module.exports, h)

  return module.exports.Page
}

export async function chunks(node: VNode, options?: server.RenderToStreamOptions): Promise<string[]> {
  const reader = renderToStream(node, options).pipeThrough(new TextDecoderStream()).getReader()
  const out: string[] = []
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return out
    out.push(value)
  }
}

export const read = async (node: VNode): Promise<string> => (await chunks(node)).join('')

type Element = DefaultTreeAdapterTypes.Element

/** Every element a browser finds in the body `html`, in document order. What a `<template>` holds is not one. */
export function elementsOf(html: string): Element[] {
  const found: Element[] = []
  const walk = (node: DefaultTreeAdapterTypes.ParentNode): void => {
    for (const child of node.childNodes) {
      if (!('tagName' in child)) continue
      found.push(child)
      walk(child)
    }
  }
  walk(parse(`<!DOCTYPE html><body>${html}`))

  return found.filter((el) => !['html', 'head', 'body'].includes(el.tagName))
}

/** Expects that a boundary with its styles, written behind any of the chunks, is three elements of the page. */
export function endsBetweenTags(parts: string[]): void {
  let html = ''
  for (const part of parts) {
    html += part
    const late = elementsOf(`${html}<style late>b { top: 0 }</style><template late></template><script late></script>`)
      .filter((el) => el.namespaceURI === 'http://www.w3.org/1999/xhtml' && el.attrs.some((attr) => attr.name === 'late'))
      .map((el) => el.tagName)
    expect(late, `…${html.slice(-60)}`).toEqual(['style', 'template', 'script'])
  }
}

const cached = Promise.resolve('data')

/** A component that has its content after this many awaits of data that is already there. */
export const dataAfter = (awaits: number, content: core.VNodeChild = h('b', null, 'data')): ComponentFn =>
  (async () => {
    for (let i = 0; i < awaits; i++) await cached

    return content
  }) as unknown as ComponentFn
