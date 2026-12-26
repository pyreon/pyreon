// Writes the renderer refuses. The strings are the real runtime text from
// `runtime-dom/src/props.ts` and `zero/src/script.tsx`.
import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

describe('diagnose: a write the renderer refuses', () => {
  it.each(['outerHTML', 'outerText'])('%s names the props for content', (name) => {
    const d = diagnoseError(
      `[Pyreon] Refused to write "${name}": it replaces the element itself, not its content. Use the sanitized \`innerHTML\` prop, \`dangerouslySetInnerHTML\`, or \`textContent\`.`,
    )
    expect(d?.cause).toContain(`\`${name}\` replaces the element itself`)
    expect(d?.fix).toContain('textContent')
  })

  it.each(['first name', ''])('a name no attribute can have (%j) points at a data-* name', (name) => {
    const d = diagnoseError(`[Pyreon] Left out the attribute "${name}": a name cannot be empty or have a space, a quote, "=", "/", "<" or ">" in it.`)
    expect(d?.cause).toContain(`\`${name}\` is not a name`)
    expect(d?.fix).toContain('data-*')
  })

  it('a handler name points at the camelCase prop', () => {
    expect(diagnoseError('[Pyreon] Refused to write event-handler attribute "onclick" (string).')?.fix).toContain('onClick')
  })

  it('a refused `<Script src>` says which URLs load', () => {
    const d = diagnoseError(
      'Error: [Pyreon] <Script> did not load "data:text/javascript,x": not a URL a script may load. Use an http(s) or relative URL.',
    )
    expect(d?.cause).toContain('http(s) or relative URL')
    expect(d?.fix).toContain('children')
  })
})
