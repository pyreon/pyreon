/**
 * A spread on an element behaves like the same props written by name (#5405):
 * live values update, handlers fire and follow their source, the last write of
 * a name wins, and a call can bring names and take them away. The same mounted,
 * hydrated and on the server, for every form an element with a spread can have.
 *
 * The table (`_element-spread-table.ts`) runs here through both compiler
 * backends, and in Chromium in `element-spread.browser.test.tsx`. The server
 * HTML that Chromium hydrates is pinned here (`fixtures/element-spread.json`);
 * regenerate it with `vitest -u`.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import type { ComponentFn, Props } from '@pyreon/core'
import * as jsxRuntime from '@pyreon/core/jsx-runtime'
import * as reactivity from '@pyreon/reactivity'
import * as server from '@pyreon/runtime-server'
import { transformSync } from 'esbuild'
import { beforeAll, describe, expect, it } from 'vitest'
import * as dom from '../index'
import { elementSpreadTable, serverCases } from './_element-spread-table'
import type { Fixture, ServerHtml } from './_element-spread-table'

const SOURCE = readFileSync(join(import.meta.dirname, 'fixtures/element-spread.fixture.tsx'), 'utf8')

const MODULES: Record<string, unknown> = {
  '@pyreon/core': core,
  '@pyreon/core/jsx-runtime': jsxRuntime,
  '@pyreon/reactivity': reactivity,
  '@pyreon/runtime-dom': dom,
  '@pyreon/runtime-server': server,
}

type Compile = (ssr: boolean) => string

const backends: [string, Compile][] = [
  ['JS', (ssr) => transformJSX_JS(SOURCE, 'element-spread.fixture.tsx', { ssr, ssrTemplate: ssr }).code],
]

try {
  const native = createRequire(import.meta.url)('../../../compiler/native/pyreon-compiler.node') as {
    transformJsx: (...args: unknown[]) => { code: string }
  }
  backends.push([
    'Rust',
    (ssr) => native.transformJsx(SOURCE, 'element-spread.fixture.tsx', ssr, null, false, undefined, ssr).code,
  ])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

/** The fixture's exports, compiled for the client or the server. */
function load(compile: Compile, ssr: boolean): Fixture {
  const js = transformSync(compile(ssr), { loader: 'tsx', jsx: 'automatic', jsxImportSource: '@pyreon/core', format: 'cjs' }).code
  const module = { exports: {} }
  // oxlint-disable-next-line no-new-func
  new Function('module', 'exports', 'require', js)(module, module.exports, (name: string) => {
    if (!(name in MODULES)) throw new Error(`unexpected import of ${name}`)

    return MODULES[name]
  })

  return module.exports as Fixture
}

for (const [backend, compile] of backends) {
  describe(`${backend} compiler`, () => {
    const html: ServerHtml = {}

    beforeAll(async () => {
      const fx = load(compile, true)
      for (const [name, component, props] of serverCases(fx)) {
        html[name] = await server.renderToString(core.h(component as unknown as ComponentFn, props as Props))
      }
    })

    elementSpreadTable(load(compile, false), () => html)

    it('the pinned HTML is what the server writes now', async () => {
      await expect(`${JSON.stringify(html, null, 2)}\n`).toMatchFileSnapshot('./fixtures/element-spread.json')
    })
  })
}
