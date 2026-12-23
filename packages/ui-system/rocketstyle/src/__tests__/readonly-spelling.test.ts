import { h } from '@pyreon/core'
import { mountReactive } from '@pyreon/test-utils'
import { describe, expect, it } from 'vitest'
import rocketstyle from '../index'

/** The class that each set of props gives an input whose styles depend on the readOnly state. */
function classes(...renders: Record<string, unknown>[]): (string | null | undefined)[] {
  const base = (props: Record<string, unknown>) => h('input', props)
  // One definition for all renders, so they share the memo of resolved states.
  const Input = rocketstyle()({ name: 'Input', component: base }).styles(
    (css) => css`
      opacity: ${(props) => (props.$rocketstate?.pseudo?.readOnly ? 0.5 : 1)};
    `,
  )

  return renders.map((props) => {
    const { container, cleanup } = mountReactive(h(Input as never, props as never))
    const name = container.querySelector('input')?.getAttribute('class')

    cleanup()

    return name
  })
}

describe('the readOnly state follows the HTML spelling too', () => {
  it('readonly gives the same style as readOnly, in every order of renders', () => {
    const [editable, html, camel, off, again] = classes({}, { readonly: true }, { readOnly: true }, { readonly: false }, {})

    expect(editable).toMatch(/^pyr-/)
    expect(html).not.toBe(editable)
    expect(camel).toBe(html)
    expect(off).toBe(editable)
    expect(again).toBe(editable)
  })

  it('readOnly wins when both are set', () => {
    const [editable, both] = classes({}, { readOnly: false, readonly: true })

    expect(both).toBe(editable)
  })
})
