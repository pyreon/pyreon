/**
 * `jsx()` takes a component with typed props the way `h()` does: the props it
 * declares, required fields included, and nothing of the wrong type. A
 * `ComponentFn` (`Props`) parameter alone rejected every component with a
 * required prop (`Show`'s `when`), so direct `jsx()` calls needed casts. The
 * checks are the `@ts-expect-error` lines: the package typecheck fails if one
 * stops being an error.
 */
import type { VNode } from '@pyreon/core'
import { ErrorBoundary, Show } from '@pyreon/core'
import { jsx } from '../jsx-runtime'

function Labeled(props: { label: string; count?: number }): VNode {
  return jsx('span', { children: `${props.label}${props.count ?? ''}` })
}

describe('jsx() with typed component props', () => {
  it('accepts the declared props, required ones included', () => {
    expect(jsx(Labeled, { label: 'a' })).toBeTruthy()
    expect(jsx(Labeled, { label: 'a', count: 1 })).toBeTruthy()
    expect(jsx(Show, { when: true, children: 'x' })).toBeTruthy()
    expect(jsx(ErrorBoundary, { fallback: () => 'error', children: 'x' })).toBeTruthy()
  })

  it('rejects a missing required prop and a prop of the wrong type', () => {
    // @ts-expect-error — `label` is required
    expect(jsx(Labeled, {})).toBeTruthy()
    // @ts-expect-error — `count` is a number
    expect(jsx(Labeled, { label: 'a', count: 'one' })).toBeTruthy()
  })
})
