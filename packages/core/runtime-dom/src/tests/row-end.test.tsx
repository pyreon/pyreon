/**
 * A list whose rows show nothing when they are mounted can still be reordered
 * once they have content. The pages, the steps and the reason: `_row-end-cases.ts`.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { transformJSX, transformJSX_JS } from '@pyreon/compiler'
import * as core from '@pyreon/core'
import * as reactivity from '@pyreon/reactivity'
import { transformSync } from 'esbuild'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as dom from '../index'
import { everyChange, everyOrder, H_PAGES, limitMoves, ROW_KINDS } from './_row-end-cases'

const SOURCE = readFileSync(join(import.meta.dirname, 'fixtures/row-end.fixture.tsx'), 'utf8')

/** The fixture through a compiler backend; the import lines are what `new Function` gets as arguments. */
function compiled(transform: (code: string, file: string) => { code: string }): typeof H_PAGES {
  const { code } = transformSync(transform(SOURCE, 'row-end.tsx').code, {
    loader: 'tsx',
    jsx: 'transform',
    jsxFactory: 'h',
    jsxFragment: 'Fragment',
    format: 'cjs',
  })
  const module = { exports: {} as typeof H_PAGES }
  const modules: Record<string, unknown> = {
    '@pyreon/core': core,
    '@pyreon/reactivity': reactivity,
    '@pyreon/runtime-dom': dom,
  }
  new Function('module', 'require', 'h', 'Fragment', code)(module, (id: string) => modules[id], core.h, core.Fragment)

  return module.exports
}

beforeEach(limitMoves)

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe.each([
  ['h()', H_PAGES],
  ['the compiler', compiled(transformJSX)],
  ['the compiler (JavaScript)', compiled(transformJSX_JS)],
])('rows that have content later, built by %s', (_by, pages) => {
  it.each(ROW_KINDS)('every order: %s (%s)', (kind) => everyOrder(pages, kind))

  it.each(ROW_KINDS)('every change: %s (%s)', (kind) => everyChange(pages, kind))
})

it('the compiled pages come from templates', () => {
  expect(transformJSX(SOURCE, 'row-end.tsx').code).toContain('_tpl(')
})
