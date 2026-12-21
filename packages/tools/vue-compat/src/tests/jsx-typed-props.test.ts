/**
 * `jsx()` and `createElement()` take a component with typed props the way
 * core's `h()` does: the props it declares, required fields included, and
 * nothing of the wrong type. A `ComponentFn` (`Props`) parameter alone
 * rejected every component with a required prop. The checks are the
 * `@ts-expect-error` lines: the package typecheck fails if one stops being an
 * error, and the accepted calls fail it if they stop being accepted.
 */
import type { VNode } from '@pyreon/core'
import { Show } from '@pyreon/core'
import { createElement, jsx } from '../jsx-runtime'

function Labeled(props: { label: string; count?: number }): VNode {
  return jsx('span', { children: `${props.label}${props.count ?? ''}` })
}

describe('typed component props', () => {
  it('jsx() accepts the declared props, required ones included', () => {
    expect(jsx(Labeled, { label: 'a' })).toBeTruthy()
    expect(jsx(Labeled, { label: 'a', count: 1 }, 'k')).toBeTruthy()
    expect(jsx(Show, { when: true, children: 'x' })).toBeTruthy()
  })

  it('jsx() rejects a missing required prop and a prop of the wrong type', () => {
    // @ts-expect-error — `label` is required
    expect(jsx(Labeled, {})).toBeTruthy()
    // @ts-expect-error — `count` is a number
    expect(jsx(Labeled, { label: 'a', count: 'one' })).toBeTruthy()
  })

  it('createElement() accepts the declared props and a key', () => {
    expect(createElement(Labeled, { label: 'a' })).toBeTruthy()
    expect(createElement(Labeled, { label: 'a', key: 'k' }, 'child')).toBeTruthy()
    expect(createElement(Show, { when: true }, 'x')).toBeTruthy()
  })

  it('createElement() rejects a missing required prop and a prop of the wrong type', () => {
    // @ts-expect-error — `label` is required
    expect(createElement(Labeled, {})).toBeTruthy()
    // @ts-expect-error — `count` is a number
    expect(createElement(Labeled, { label: 'a', count: 'one' })).toBeTruthy()
  })
})
