import { describe, expect, it } from 'vitest'
import { optimizeBreakpointDeltas } from '../responsive'

describe('optimizeBreakpointDeltas', () => {
  describe('cascade pruning', () => {
    it('returns input unchanged when there is one or fewer breakpoints', () => {
      expect(optimizeBreakpointDeltas([])).toEqual([])
      expect(optimizeBreakpointDeltas(['color: red;'])).toEqual(['color: red;'])
    })

    it('strips re-emitted unchanged declarations from later breakpoints', () => {
      const out = optimizeBreakpointDeltas([
        'color: red; padding: 0;',
        'color: red; padding: 1rem;',
      ])
      expect(out[0]).toBe('color: red; padding: 0;')
      // `color: red` was already in the cascade — only padding survives
      expect(out[1]).toBe('padding: 1rem;')
    })

    it('keeps changed declarations across multiple breakpoints', () => {
      const out = optimizeBreakpointDeltas([
        'color: red; font-size: 12px;',
        'color: blue; font-size: 12px;',
        'color: blue; font-size: 16px;',
      ])
      expect(out[0]).toBe('color: red; font-size: 12px;')
      expect(out[1]).toBe('color: blue;')
      expect(out[2]).toBe('font-size: 16px;')
    })

    it('re-emits a value that reverts to an earlier one (running cascade, not first-seen)', () => {
      // A first-seen dedup would DROP md's `color: red` (red was already seen
      // at xs) → the element would incorrectly stay blue from `md` up. The
      // optimizer diffs against the RUNNING cascade (last emitted = blue at
      // sm), so the revert to red MUST be re-emitted — never a dropped reset.
      const out = optimizeBreakpointDeltas([
        'color: red;', // xs
        'color: blue;', // sm
        'color: red;', // md — reverts to red
      ])
      expect(out[0]).toBe('color: red;')
      expect(out[1]).toBe('color: blue;')
      expect(out[2]).toBe('color: red;')
    })

    it('emits empty string when a later breakpoint adds no deltas', () => {
      const out = optimizeBreakpointDeltas(['color: red; padding: 0;', 'color: red; padding: 0;'])
      expect(out[0]).toBe('color: red; padding: 0;')
      expect(out[1]).toBe('')
    })

    it('passes through empty / null breakpoints unchanged', () => {
      const out = optimizeBreakpointDeltas(['color: red;', '', 'color: blue;'])
      expect(out[0]).toBe('color: red;')
      expect(out[1]).toBe('')
      expect(out[2]).toBe('color: blue;')
    })
  })

  describe('parser edge cases', () => {
    it('skips colons inside parens (linear-gradient args)', () => {
      const out = optimizeBreakpointDeltas([
        'background: linear-gradient(red 0%, blue 100%);',
        'background: linear-gradient(red 0%, blue 100%);',
      ])
      expect(out[0]).toBe('background: linear-gradient(red 0%, blue 100%);')
      // Same value cascades — delta is empty
      expect(out[1]).toBe('')
    })

    it('skips semicolons inside quoted strings (content: ";")', () => {
      const out = optimizeBreakpointDeltas([
        `content: ";"; color: red;`,
        `content: ";"; color: blue;`,
      ])
      // Both declarations parsed correctly on bp1; bp2 only color delta
      expect(out[0]).toContain(`content: ";";`)
      expect(out[0]).toContain('color: red;')
      expect(out[1]).toBe('color: blue;')
    })

    it('treats nested selector blocks as opaque, deduped by exact text', () => {
      const out = optimizeBreakpointDeltas([
        '&:hover { color: red; } padding: 0;',
        '&:hover { color: red; } padding: 1rem;',
      ])
      // The hover block dedupes; padding delta survives
      expect(out[1]).not.toContain('&:hover')
      expect(out[1]).toContain('padding: 1rem;')
    })

    it('keeps differently-shaped nested blocks across breakpoints', () => {
      const out = optimizeBreakpointDeltas(['&:hover { color: red; }', '&:hover { color: blue; }'])
      expect(out[0]).toContain('&:hover { color: red; }')
      // Different inner text → not deduped
      expect(out[1]).toContain('&:hover { color: blue; }')
    })

    it('handles trailing declarations with no terminating semicolon', () => {
      const out = optimizeBreakpointDeltas(['color: red', 'color: blue'])
      expect(out[0]).toBe('color: red;')
      expect(out[1]).toBe('color: blue;')
    })

    it('preserves @supports / @media-style nested blocks as opaque blocks', () => {
      const out = optimizeBreakpointDeltas([
        '@supports (display: grid) { display: grid; }',
        '@supports (display: grid) { display: grid; } color: red;',
      ])
      expect(out[0]).toBe('@supports (display: grid) { display: grid; }')
      // @supports block dedupes; color is new
      expect(out[1]).toBe('color: red;')
    })

    it('writes a longhand after its shorthand', () => {
      const out = optimizeBreakpointDeltas(['padding: 1rem;', 'padding-top: 0;'])
      expect(out[0]).toBe('padding: 1rem;')
      expect(out[1]).toBe('padding-top: 0;')
    })

    it('keeps malformed declaration-shaped fragments without losing them', () => {
      const out = optimizeBreakpointDeltas([':abc;', ':abc;'])
      // No prop name (starts with `:`) → kept as opaque block; deduped on bp2
      expect(out[0]).toBe(':abc;')
      expect(out[1]).toBe('')
    })

    it('skips escaped characters inside quoted strings', () => {
      // A backslash inside a quoted value triggers the escape branch — the
      // parser skips the next char so the escaped quote does NOT close the
      // string. The decl must parse as a single `content` declaration.
      const css = String.raw`content: "a\"b;"; color: red;`
      const out = optimizeBreakpointDeltas([css, css])
      // Identical input cascades → bp2 is fully deduped to empty.
      expect(out[0]).toContain('color: red;')
      expect(out[1]).toBe('')
    })

    it('handles nested selector blocks deeper than one level', () => {
      // Double-nested braces: the inner `}` decrements depth 2→1 (depth !== 0,
      // so the block is NOT yet captured) and the outer `}` decrements 1→0.
      const block = '&:hover { & span { color: red; } padding: 0; }'
      const out = optimizeBreakpointDeltas([block, block])
      expect(out[0]).toContain('& span { color: red; }')
      // Identical nested block dedupes on bp2.
      expect(out[1]).toBe('')
    })
  })

  describe('an entry is left out only while it has its effect', () => {
    const last = (...parts: string[]) => optimizeBreakpointDeltas(parts).at(-1)

    it.each([
      // a shorthand that changed resets what is written after it
      [
        'background-size: cover;',
        'background: red; background-size: cover;',
        'background: blue; background-size: cover;',
      ],
      ['line-height: 2;', 'font: 1rem a; line-height: 2;', 'font: 2rem a; line-height: 2;'],
      [
        'border-color: blue;',
        'border-top: 1px solid red; border-color: blue;',
        'border-top: 2px solid red; border-color: blue;',
      ],
      ['top: 1px;', 'inset: 0; top: 1px;', 'inset: 4px; top: 1px;'],
      ['row-gap: 1px;', 'gap: 0; row-gap: 1px;', 'gap: 4px; row-gap: 1px;'],
      [
        'align-items: end;',
        'place-items: center; align-items: end;',
        'place-items: start; align-items: end;',
      ],
      // a logical side is a physical one
      [
        'margin-left: 0;',
        'margin-inline: 1px; margin-left: 0;',
        'margin-inline: 2px; margin-left: 0;',
      ],
      ['width: 1px;', 'inline-size: 2px; width: 1px;', 'inline-size: 3px; width: 1px;'],
      // blocks that can match together
      [
        '&:focus { color: blue; }',
        '&:hover { color: red; } &:focus { color: blue; }',
        '&:hover { color: tan; } &:focus { color: blue; }',
      ],
      [
        '@supports (a: b) { top: 0; }',
        'left: 0; @supports (a: b) { top: 0; }',
        'left: 1px; @supports (a: b) { top: 0; }',
      ],
      [
        'left: 0;',
        '@supports (a: b) { left: 1px; } left: 0;',
        '@supports (a: b) { left: 2px; } left: 0;',
      ],
    ])('repeats %s', (repeated, first, second) => {
      expect(last(first, second)).toContain(repeated)
      // and leaves it out again when nothing changed
      expect(last(first, second, second)).toBe('')
    })

    it.each([
      ['padding: 1rem;', 'padding-top: 0;'],
      ['border-color: red;', 'border-top: 1px solid blue;'],
      ['margin-left: 1px;', 'margin-inline-start: 2px;'],
      ['color: red;', 'color: blue;'],
      ['&:hover { color: red; }', '&:hover { color: blue; }'],
    ])('%s comes back after %s', (a, b) => {
      expect(last(a, b, a)).toBe(a)
      expect(last(b, a, b)).toBe(b)
    })

    it('does not repeat what the change leaves alone', () => {
      expect(last('margin-top: 0; margin-bottom: 0;', 'margin-top: 1px; margin-bottom: 0;')).toBe(
        'margin-top: 1px;',
      )
      expect(last('font-size: 1rem; color: red;', 'font-size: 2rem; color: red;')).toBe(
        'font-size: 2rem;',
      )
      expect(last('&:hover { top: 0; } color: red;', '&:hover { top: 0; } color: blue;')).toBe(
        'color: blue;',
      )
      expect(
        last('background-color: red; color: red;', 'background-color: red; color: blue;'),
      ).toBe('color: blue;')
      expect(last('font-size: 1rem; width: 1px;', 'font-size: 1rem; width: 2px;')).toBe(
        'width: 2px;',
      )
      expect(last('--gap: 1px; --gap-x: 2px;', '--gap: 3px; --gap-x: 2px;')).toBe('--gap: 3px;')
    })

    it('does not repeat a block of another cascade layer', () => {
      const own = '@layer instance{ color: red; }'
      expect(last(`left: 0; ${own}`, `left: 1px; ${own}`)).toBe('left: 1px;')
      expect(last(`&:hover { left: 0; } ${own}`, `&:hover { left: 1px; } ${own}`)).toBe(
        '&:hover { left: 1px; }',
      )
    })

    it('keeps a fallback value and its better form together', () => {
      const both = 'height: 100vh; height: 100dvh;'
      expect(optimizeBreakpointDeltas([both, both, 'height: 100vh;'])).toEqual([
        both,
        '',
        'height: 100vh;',
      ])
    })
  })

  describe('comments', () => {
    it('do not split a declaration', () => {
      expect(optimizeBreakpointDeltas(['/* a; b { */ color: red; /* } */', 'color: red;'])).toEqual(
        ['color: red;', ''],
      )
    })

    it('are not seen inside a string or a url', () => {
      const css = `content: "/* a */"; background: url(a/*.png);`
      expect(optimizeBreakpointDeltas([css, ''])[0]).toBe(css)
    })

    it('run to the end when nothing closes them', () => {
      expect(optimizeBreakpointDeltas(['color: red; /* top: 0;', ''])[0]).toBe('color: red;')
    })

    it('writes the text of the only breakpoint that has one like the first of several', () => {
      const alone = (css: string) => optimizeBreakpointDeltas(['', css, ''])[1]
      // The second text shares nothing with the first, so the first is written by the parser.
      const parsed = (css: string) => optimizeBreakpointDeltas([css, 'zoom: 1;'])[0]
      const parts = [
        'color: red;', 'color:red;', 'padding: 1rem 2px;', 'top : 0;', 'top: 0', ';', ' ', '\n  ', '\t', 'COLOR: Red;', '--Own: 1;', 'font-family: Arial, sans-serif;',
        'font-family: "a;b";', "content: ';';", 'background: url(a;b);', 'background: url(data:image/png;base64,x);', '&:hover { top: 0; left: 0 }', '@media print { top: 0; }',
        '/* a: b; */', 'width: calc(1px + 2px);', 'color: var(--a);', 'margin: 0 !important;', 'grid-area: a / b;', '\\', 'loose', 'transition: top 1s,left 1s;',
      ]
      let seed = 11
      const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n
      for (let i = 0; i < 4000; i++) {
        const css = Array.from({ length: 1 + next(5) }, () => parts[next(parts.length)]).join('')
        expect(alone(css), JSON.stringify(css)).toBe(parsed(css))
      }
      expect(alone('color: red;padding: 1rem;')).toBe('color: red; padding: 1rem;')
      expect(optimizeBreakpointDeltas(['', ''])).toEqual(['', ''])
    })

    it('keeps what the first breakpoint says twice', () => {
      const css = 'color: red; color: blue; color: red;'
      expect(optimizeBreakpointDeltas([css, 'color: red; top: 0;'])).toEqual([css, 'top: 0;'])
    })
  })
})
