// The dev warning @pyreon/runtime-dom `_tpl` logs when parsing a template
// string inside its `<svg>` / `<math>` wrapper moved an HTML element out
// (`warnForeignSpill` in runtime-dom/src/template.ts). Fed the exact text.
import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

const spill = (ns: 'SVG' | 'MathML', html: string) =>
  `[Pyreon] _tpl: an HTML element in this ${ns} template ends foreign content, so the parser moved it out and it is dropped: ${html}. Put HTML inside <foreignObject> (SVG) or <mtext> / <annotation-xml encoding="text/html"> (MathML), or build the element with h().`

describe('diagnose: a foreign template that lost an HTML element', () => {
  it('names the namespace and the integration points to use', () => {
    for (const [ns, html] of [
      ['MathML', '<mrow><mi>a</mi><div>d</div></mrow>'],
      ['SVG', '<g><p>p</p></g>'],
    ] as const) {
      const d = diagnoseError(spill(ns, html))
      expect(d?.cause).toContain(`rooted at ${ns === 'SVG' ? 'an' : 'a'} ${ns} element`)
      expect(d?.fix).toContain('<foreignObject>')
      expect(d?.fix).toContain('<mtext>')
      expect(d?.fixCode).toContain('<foreignObject')
    }
  })

  it('does not match unrelated _tpl messages', () => {
    expect(diagnoseError('[Pyreon] _tpl: unknown flag')?.cause ?? '').not.toContain('ends foreign content')
  })
})
