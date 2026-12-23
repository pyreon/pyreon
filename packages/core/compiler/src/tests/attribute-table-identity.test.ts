import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PROPERTY_ONLY_PROPS, WORD_ATTR_RE } from '@pyreon/core/internal'
import { describe, expect, it } from 'vitest'

import { transformJSX, transformJSX_JS, WORD_ATTRS } from '../jsx'

/**
 * The attributes whose boolean is a word (`draggable="false"`). The runtimes
 * ask the pattern of `@pyreon/core`; the compiler cannot import core, so each
 * backend has a list of the names. What the lists do is tested by the attribute
 * table in runtime-dom (`attribute-table.test.ts`), for every attribute.
 */
describe('the word attributes of the compiler are those of @pyreon/core', () => {
  // `/^(aria|(contenteditable|…)$)/i`: the names of the inner group.
  const core = (/\|\(([a-z|]+)\)\$\)$/.exec(WORD_ATTR_RE.source)?.[1] ?? '').split('|').sort()

  it('are names, and `aria-*` in any spelling', () => {
    expect(core.length).toBeGreaterThan(4)
    for (const name of [...core, 'aria-hidden', 'ariaHidden', 'spellCheck']) expect(WORD_ATTR_RE.test(name), name).toBe(true)
    for (const name of ['hidden', 'values', 'defaultValue', 'data-aria']) expect(WORD_ATTR_RE.test(name), name).toBe(false)
  })

  it('in the JavaScript backend', () => {
    expect([...WORD_ATTRS].sort(), 'src/jsx.ts:WORD_ATTRS').toEqual(core)
  })

  it('in the Rust backend', () => {
    const source = readFileSync(join(import.meta.dirname, '../../native/src/lib.rs'), 'utf8')
    const body = /fn is_word_attr\(name: &str\) -> bool \{([\s\S]*?)\n\}/.exec(source)?.[1] ?? ''
    const names = [...body.matchAll(/"([a-z]+)"/g)].map((m) => m[1]).filter((name) => name !== 'aria')
    expect(names.sort(), 'native/src/lib.rs:is_word_attr').toEqual(core)
  })
})

/** The markup that the compiler wrote. JSX that it leaves for `h()` is not in here: core's list decides there. */
const markup = (code: string): string => (code.match(/"<(?:[^"\\]|\\.)*"/g) ?? []).join('\n').toLowerCase()

/** Props without an attribute: no backend may write one, fixed or live, for the client or the server. */
describe('PROPERTY_ONLY_PROPS of @pyreon/core write no attribute', () => {
  it.each([...PROPERTY_ONLY_PROPS])('%s', (name) => {
    const tag = name === 'indeterminate' ? 'input' : 'video'
    for (const value of ['1', '"x"', 'live()']) {
      // In a parent: a lone element without children is no template.
      const source = `export const A = () => <div><${tag} ${name}={${value}} /></div>`
      for (const compile of [transformJSX, transformJSX_JS]) {
        const client = compile(source, 'a.tsx').code
        const server = compile(source, 'a.tsx', { ssr: true, ssrTemplate: true }).code
        expect(client).not.toContain('_setAttr(')
        expect(server).not.toContain('_ssrAttrGen(')
        for (const code of [client, server]) expect(markup(code)).not.toContain(` ${name.toLowerCase()}`)
      }
    }
  })
})

/** They are the element's content. The server renderer writes it, so a compiled string must not hold the element. */
describe('content props stay with h() on the server', () => {
  it.each(['textContent', 'innerText', 'innerHTML', 'dangerouslySetInnerHTML'])('%s', (name) => {
    for (const value of ['"x"', 'live()']) {
      for (const compile of [transformJSX, transformJSX_JS]) {
        const { code } = compile(`export const A = () => <div><p ${name}={${value}} /></div>`, 'a.tsx', { ssr: true, ssrTemplate: true })
        expect(code).toMatch(new RegExp(`<p ${name}=`))
        expect(code).not.toContain('_ssr')
      }
    }
  })
})
