import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { isEventHandlerAttr, URL_ATTRS } from '@pyreon/core'
import { HANDLER_NAMES, ON_NAME_FORMS, ORDINARY_ON_NAMES } from '@pyreon/test-utils/url-guard-cases'
import { describe, expect, it } from 'vitest'

import { transformJSX } from '../index'
import { SSR_HANDLER_NAME_RE, SSR_URL_ATTRS, transformJSX_JS } from '../jsx'

/**
 * The compiler cannot IMPORT core's `URL_ATTRS` at runtime — it is a build-time
 * tool with no `@pyreon/core` dependency, and taking one would invert the
 * layering (core is compiled BY this package). So the set is MIRRORED, in two
 * places: `jsx.ts` for the JS backend and `native/src/lib.rs` for the Rust one.
 *
 * A comment saying "kept in sync" is not a mechanism, and these copies proved
 * it. `xlink:href` was added to core's `URL_ATTRS` to close a named vector —
 * SVG's URL attribute, whose qualified name is not `href`, so
 * `<a xlink:href="javascript:…">` inside inline SVG is clickable in every
 * browser. Both compiler copies stayed at seven entries.
 *
 * The consequence was not a missed optimization. An attribute absent from this
 * set is classified GENERIC and routed to `_ssrAttrGen`, the lean SSR helper
 * whose own docblock says it skips the url-guard regex — so the compiled SSR
 * path (default-on whenever `@pyreon/runtime-server` resolves) emitted
 * `xlink:href="javascript:alert(1)"` verbatim, while the h() SSR path, the
 * client `applyAttrProp` path and the DOMParser sanitizer all blocked it. One
 * path of four shipped it, into the initial HTML, which the browser parses
 * before any of our code runs.
 *
 * So: identity, both directions, against the real source of truth.
 */
describe('SSR_URL_ATTRS is identity-locked to core URL_ATTRS', () => {
  it('the mirror is neither missing nor inventing an entry', () => {
    const mirror = [...SSR_URL_ATTRS].sort()
    const source = [...URL_ATTRS].sort()
    expect(
      mirror,
      'packages/core/compiler/src/jsx.ts:SSR_URL_ATTRS has drifted from ' +
        'packages/core/core/src/url-guard.ts:URL_ATTRS. An attribute missing ' +
        'here routes to _ssrAttrGen, which SKIPS the url-guard — a javascript: ' +
        'URL then reaches the SSR output. Mirror the Rust copy too ' +
        '(native/src/lib.rs:ssr_is_url_attr).',
    ).toEqual(source)
  })

  it('is not vacuously empty (guards the import above)', () => {
    expect(SSR_URL_ATTRS.size).toBeGreaterThan(5)
    expect(SSR_URL_ATTRS.has('xlink:href')).toBe(true)
  })

  // Behavioural, and backend-agnostic: `transformJSX` prefers the native
  // binary when one is built, so in CI this exercises the Rust mirror too.
  // A source-level assertion on the JS Set alone cannot see lib.rs.
  for (const attr of [...URL_ATTRS]) {
    it(`compiled SSR routes a dynamic ${attr} through the GUARDED helper`, () => {
      const tag = attr === 'xlink:href' ? 'a' : 'a'
      const src = `const v = "javascript:alert(1)"\nexport const C = () => <${tag} ${attr}={v}>x</${tag}>`
      const out = transformJSX(src, 'c.tsx', {
        ssr: true,
        ssrTemplate: true,
      } as never)
      const code = typeof out === 'string' ? out : (out as { code: string }).code
      const line = code.split('\n').find((l) => l.includes(attr)) ?? code
      // The lean generic helper is exactly the one that skips the guard.
      expect(
        line,
        `a dynamic ${attr} must NOT be emitted through _ssrAttrGen — that helper skips the url-guard`,
      ).not.toContain('_ssrAttrGen')
    })
  }
})

/**
 * The rule for event-handler names, which exists three times: core's
 * `isEventHandlerAttr` (the runtime), `SSR_HANDLER_NAME_RE` in `jsx.ts` and
 * `is_handler_name` in lib.rs. Compared as source, so the Rust copy is held even
 * where no native binary is built, and by what each backend emits.
 */
describe('the rule for event-handler names is the same in core and in both backends', () => {
  const root = (): string => {
    let d = resolve(__dirname)
    while (!existsSync(join(d, '.git')) && dirname(d) !== d) d = dirname(d)
    return d
  }
  const read = (path: string): string => readFileSync(join(root(), path), 'utf8')

  it('the pattern in jsx.ts is the pattern in core', () => {
    const core = /const HANDLER_NAME_RE = (\/.+\/i)\n/.exec(read('packages/core/core/src/url-guard.ts'))
    expect(core, 'HANDLER_NAME_RE was not found in core/src/url-guard.ts').not.toBeNull()
    expect(String(SSR_HANDLER_NAME_RE)).toBe(core![1])
  })

  it('the words in lib.rs are the words of the pattern', () => {
    const rust = /const ORDINARY_ON_WORDS: &\[&str\] = &\[\n([\s\S]*?)\n\];/.exec(read('packages/core/compiler/native/src/lib.rs'))
    expect(rust, 'ORDINARY_ON_WORDS was not found in native/src/lib.rs').not.toBeNull()
    const inRust = [...rust![1]!.matchAll(/"([^"]+)"/g)].map((m) => m[1]!).sort()
    const inPattern = /\(\?:([a-z|]+)\)/.exec(SSR_HANDLER_NAME_RE.source)![1]!.split('|').sort()
    expect(inRust).toEqual(inPattern)
    expect(ORDINARY_ON_NAMES.map((name) => name.slice(2)).sort()).toEqual(inPattern)
  })

  describe.each([
    ['the JavaScript backend', transformJSX_JS],
    // The native one when its binary is present.
    ['the backend an app gets', transformJSX],
  ])('%s', (_backend, transform) => {
    const compile = (attr: string, ssr: boolean): string =>
      transform(`const a = <div ${attr}>y</div>`, 'a.tsx', { ssr, ssrTemplate: ssr }).code

    it('leaves no known handler name in a server template', () => {
      const kept: string[] = []
      for (const name of HANDLER_NAMES) {
        for (const attr of [`${name}="x"`, `${name}={v}`]) if (compile(attr, true).includes(name)) kept.push(attr)
      }
      expect(kept).toEqual([])
    })

    it('leaves each known handler name to the runtime in a client build', () => {
      const baked: string[] = []
      for (const name of HANDLER_NAMES) {
        for (const attr of [`${name}="x"`, `${name}={v}`]) if (compile(attr, false).includes('_tpl(')) baked.push(attr)
      }
      expect(baked).toEqual([])
    })

    it('bakes the ordinary words', () => {
      for (const name of ORDINARY_ON_NAMES) {
        expect(compile(`${name}="x"`, true)).toContain(`<div ${name}=\\"x\\">`)
        expect(compile(`${name}="x"`, false)).toContain(`_tpl("<div ${name}=\\"x\\">`)
      }
    })

    it.each(ON_NAME_FORMS)('a server template with the name %s (a handler: %s)', (name, handler) => {
      const code = compile(`${name}={v}`, true)
      expect(isEventHandlerAttr(name)).toBe(handler)
      expect(code.toLowerCase().includes(name.toLowerCase())).toBe(!handler)
    })
  })
})
