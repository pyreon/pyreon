/**
 * #5279: the node half of `tpl-mathml-root.browser.test.tsx`. happy-dom does not
 * parse MathML, so the namespace proof is the Chromium file; this one pins that
 * the fixture compiles to MathML-flagged templates and that the server HTML the
 * browser test hydrates (`_mathml-root-cases.ts`) is what `renderToString`
 * really renders for the compiled fixture.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { transformJSX } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import * as jsxRuntime from '@pyreon/core/jsx-runtime'
import * as reactivity from '@pyreon/reactivity'
import * as runtimeServer from '@pyreon/runtime-server'
import { transformSync } from 'esbuild'
import { describe, expect, it } from 'vitest'
import * as runtimeDom from '../index'
import { FORMULA_SSR, GUARDED_SSR } from './_mathml-root-cases'

const FIXTURE = join(import.meta.dirname, 'fixtures', 'mathml-root.fixture.tsx')
const SOURCE = readFileSync(FIXTURE, 'utf8')

const MODULES: Record<string, unknown> = {
  '@pyreon/core': core,
  '@pyreon/core/jsx-runtime': jsxRuntime,
  '@pyreon/reactivity': reactivity,
  '@pyreon/runtime-dom': runtimeDom,
  '@pyreon/runtime-server': runtimeServer,
}

/** The fixture's exports, compiled by the real compiler (client or SSR emit). */
function load(ssr: boolean): Record<string, (props: Record<string, unknown>) => VNodeChild> {
  const { code } = transformJSX(SOURCE, FIXTURE, (ssr ? { ssr: true } : {}) as never)
  const cjs = transformSync(code, {
    loader: 'tsx',
    jsx: 'automatic',
    jsxImportSource: '@pyreon/core',
    format: 'cjs',
  }).code
  const module = { exports: {} as Record<string, (props: Record<string, unknown>) => VNodeChild> }
  const require = (id: string): unknown => {
    const mod = MODULES[id]
    if (!mod) throw new Error(`[test] compiled fixture imports an unmapped module ${id}`)

    return mod
  }
  new Function('require', 'exports', 'module', cjs)(require, module.exports, module)

  return module.exports
}

describe('MathML-rooted fixture (#5279)', () => {
  it('the client emit flags every MathML-rooted template with 4 (5 for a keyed row)', () => {
    const { code } = transformJSX(SOURCE, FIXTURE)
    for (const root of [
      '_tplNs("<mi data-testid=\\"mi\\">y</mi>", () => null, 4)',
      '_tplNs("<mrow data-testid=\\"sum\\"><mi>x</mi><mo>+</mo><mn>1</mn></mrow>", () => null, 4)',
      '_tplNs("<mtext data-testid=\\"label\\"><b>bold</b></mtext>", () => null, 4)',
      '_tplNs("<mi data-testid=\\"cond-mi\\">a</mi>", () => null, 4)',
    ]) {
      expect(code).toContain(root)
    }
    expect(code).toMatch(/_tplNs\("<semantics [^]*?<\/semantics>", \(\) => null, 4\)/)
    // The keyed row, the `<For>` row and the bound `<mrow>`: each bind closes with its flag.
    expect(code.match(/\n\}, 5, n\)\)\)/g)).toHaveLength(1)
    expect(code.match(/\n\}, 4\)/g)).toHaveLength(2)
    // A component rooted at a tag HTML shares with SVG is placed where it is
    // mounted (flag 64), not guessed from its content (#5285).
    expect(code).toContain('_tplNs("<a href=\\"#x\\" data-testid=\\"svg-a\\"><text>link</text></a>", () => null, 64)')
  })

  it('the server HTML the browser test hydrates is what renderToString renders', async () => {
    const ssr = load(true)
    expect(await runtimeServer.renderToString(core.h(ssr.Formula!, null))).toBe(FORMULA_SSR)
    expect(await runtimeServer.renderToString(core.h(ssr.Guarded!, null))).toBe(GUARDED_SSR)
  })
})
