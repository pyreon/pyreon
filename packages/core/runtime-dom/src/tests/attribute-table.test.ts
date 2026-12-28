/**
 * The server half of the attribute table (`_attribute-table.ts`): what
 * `renderToString` writes for `h()` and for the output of both compiler
 * backends, for every attribute of the HTML and SVG standards.
 */
import { createRequire } from 'node:module'
import { transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import * as jsxRuntime from '@pyreon/core/jsx-runtime'
import * as server from '@pyreon/runtime-server'
import { SVG_ATTRIBUTES } from '@pyreon/test-utils/standard-attributes'
import { transformSync } from 'esbuild'
import { beforeAll, describe, expect, it } from 'vitest'
import { attributeTableSource, elementFor, expectedHtml, SITES, spreadId } from './_attribute-table'

type Compile = (source: string, ssr: boolean) => string

const js: Compile = (source, ssr) => transformJSX_JS(source, 'table.tsx', { ssr, ssrTemplate: ssr }).code
let rust: Compile | undefined

try {
  const native = createRequire(import.meta.url)('../../../compiler/native/pyreon-compiler.node') as {
    transformJsx: (...args: unknown[]) => { code: string }
  }
  rust = (source, ssr) => native.transformJsx(source, 'table.tsx', ssr, null, false, undefined, ssr).code
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

const MODULES: Record<string, unknown> = {
  '@pyreon/core': core,
  '@pyreon/core/jsx-runtime': jsxRuntime,
  '@pyreon/runtime-server': server,
}

interface Table {
  DYNAMIC: Record<string, ComponentFn<{ value: unknown }>>
  STATIC: Record<string, ComponentFn[]>
  SPREAD: Record<string, ComponentFn<Record<string, unknown>>>
}

function load(code: string): Table {
  const cjs = transformSync(code, { loader: 'tsx', jsx: 'automatic', jsxImportSource: '@pyreon/core', format: 'cjs' }).code
  const module = { exports: {} }
  // oxlint-disable-next-line no-new-func
  new Function('module', 'exports', 'require', cjs)(module, module.exports, (name: string) => {
    if (!(name in MODULES)) throw new Error(`unexpected import of ${name}`)

    return MODULES[name]
  })

  return module.exports as Table
}

/** The HTML without the difference between `<img>` and `<img />`, and without `=""`. */
const plain = (html: string) => html.replaceAll(' />', '>').replaceAll('=""', '')

async function differences(render: (site: (typeof SITES)[number], index: number, value: unknown) => VNodeChild): Promise<string[]> {
  const found: string[] = []
  for (const site of SITES) {
    for (const [i, value] of [...site.values, true].entries()) {
      const got = plain(await server.renderToString(render(site, i, value) as never))
      const want = plain(expectedHtml(site, value))
      if (got !== want) found.push(`${site.prop}={${JSON.stringify(value)}}: ${got}, not ${want}`)
    }
  }

  return found
}

it('the table has the attributes of both standards', () => {
  expect(SITES.length).toBeGreaterThan(700)
  expect(SITES.some((s) => s.id === 'div draggable') && SITES.some((s) => s.id === 'g preserveAlpha')).toBe(true)
})

it('the table compiles to templates, except for two names that the compiler leaves to h()', () => {
  const lines = js(attributeTableSource().split('export const SPREAD')[0] as string, false).split('\n')
  const ids = (start: string) => lines.filter((line) => line.includes(start)).map((line) => line.split('"')[1])

  expect(ids('": (props) => <')).toEqual(['form acceptCharset', 'meta httpEquiv'])
  expect(ids('": (props) => _tpl(')).toHaveLength(SITES.length - 2)
})

it('h() on the server', async () => {
  expect(await differences((site, _, value) => elementFor(core.h, site, value))).toEqual([])
})

it('the server takes the camelCase spelling of every SVG attribute with a dash', async () => {
  const names = SVG_ATTRIBUTES.map((attr) => [attr.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()), attr] as const)
  // `pathLength` is an attribute itself.
  const dashed = names.filter(([prop, attr]) => prop !== attr && prop !== 'pathLength')
  expect(dashed.length).toBeGreaterThan(40)
  for (const [prop, attr] of dashed) expect(await server.renderToString(core.h('g', { [prop]: 'x' }))).toBe(`<g ${attr}="x"></g>`)
})

it('a boolean `value` is its word on a form control, as the property makes it', async () => {
  const option = (value: boolean) => core.h('option', { value } as never, 'x')
  const select = core.h('select', { value: false } as never, option(true), option(false))

  expect(plain(await server.renderToString(select))).toBe(
    '<select><option value="true">x</option><option value="false" selected>x</option></select>',
  )
  expect(await server.renderToString(core.h('textarea', { value: true } as never))).toBe('<textarea>true</textarea>')
  expect(plain(await server.renderToString(core.h('input', { defaultValue: false } as never)))).toBe('<input>')
})

for (const [backend, compile] of [['JS', js], ...(rust ? [['Rust', rust] as const] : [])] as const) {
  describe(`compiled by ${backend} for the server`, () => {
    let table: Table
    beforeAll(() => {
      table = load(compile(attributeTableSource(), true))
    })

    it('a value from a prop', async () => {
      expect(await differences((site, _, value) => core.h(table.DYNAMIC[site.id] as ComponentFn<{ value: unknown }>, { value }))).toEqual([])
    })

    it('a spread', async () => {
      expect(
        await differences((site, _, value) =>
          core.h(table.SPREAD[spreadId(site)] as ComponentFn<Record<string, unknown>>, { [site.prop]: value }),
        ),
      ).toEqual([])
    })

    it('a value in the JSX', async () => {
      expect(await differences((site, i) => core.h(table.STATIC[site.id]?.[i] as ComponentFn, null))).toEqual([])
    })
  })
}

it.runIf(rust)('both backends write the same code', () => {
  const source = attributeTableSource()
  for (const ssr of [false, true]) expect(rust?.(source, ssr) === js(source, ssr), ssr ? 'server' : 'client').toBe(true)
})
