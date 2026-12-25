/**
 * Locks the server half of `tpl-svg-shared-root.browser.test.tsx` (#5285):
 * neither the compiler nor `renderToString` runs in the page, so the browser
 * test hydrates over the strings in `fixtures/svg-shared-root.ssr.ts`. This
 * test compiles the same fixture through the real compiler in SSR mode,
 * renders each component and asserts it produces exactly those strings, so a
 * drift on the server side fails here.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { transformJSX } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import * as jsxRuntime from '@pyreon/core/jsx-runtime'
import * as reactivity from '@pyreon/reactivity'
import * as runtimeServer from '@pyreon/runtime-server'
import { transformSync } from 'esbuild'
import { describe, expect, it } from 'vitest'
import * as runtimeDom from '../index'
import { SSR, SSR_PROPS } from './fixtures/svg-shared-root.ssr'

const FIXTURE = join(import.meta.dirname, 'fixtures', 'svg-shared-root.fixture.tsx')

const MODULES: Record<string, unknown> = {
  '@pyreon/core': core,
  '@pyreon/core/jsx-runtime': jsxRuntime,
  '@pyreon/reactivity': reactivity,
  '@pyreon/runtime-dom': runtimeDom,
  '@pyreon/runtime-server': runtimeServer,
}

/** Evaluate compiled fixture code as a CommonJS module over the workspace packages. */
function load(code: string): Record<string, core.ComponentFn> {
  const cjs = transformSync(code, {
    loader: 'tsx',
    jsx: 'automatic',
    jsxImportSource: '@pyreon/core',
    format: 'cjs',
  }).code
  const module = { exports: {} as Record<string, core.ComponentFn> }
  const require = (id: string): unknown => {
    if (!(id in MODULES)) throw new Error(`unexpected import ${id}`)
    return MODULES[id]
  }
  new Function('require', 'exports', 'module', cjs)(require, module.exports, module)

  return module.exports
}

describe('the server markup the #5285 browser test hydrates over', () => {
  const ssr = load(transformJSX(readFileSync(FIXTURE, 'utf8'), FIXTURE, { ssr: true }).code)

  it.each(Object.keys(SSR))('%s renders the locked string', async (name) => {
    const component = ssr[name]
    expect(component).toBeTypeOf('function')
    const html = await runtimeServer.renderToString(core.h(component as core.ComponentFn, SSR_PROPS))
    expect(html).toBe(SSR[name])
  })
})
