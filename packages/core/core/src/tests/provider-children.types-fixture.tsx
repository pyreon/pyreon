/**
 * Type-only fixture for `vnode-child-accessor.types.test.ts`: a component that ends with
 * `return () => props.children`, used in JSX. Checked by `tsc --noEmit` (core's vitest config has no
 * JSX transform, so it is never imported by a test). With an accessor type that cannot return another
 * accessor, each use of these components is a TS2786 error.
 */
import type {} from '../jsx-runtime'
import { nativeCompat } from '../compat-marker'
import type { VNodeChild } from '../types'

type Props = { children?: VNodeChild }

function Provider(props: Props) {
  return () => props.children
}

function Declared(props: Props): VNodeChild {
  return () => props.children
}

const Marked = nativeCompat((props: Props) => () => props.children)

const name = (): string | null => null

export const plain = (
  <Provider>
    <p>text</p>
  </Provider>
)

export const declared = <Declared>{name}</Declared>
export const marked = <Marked>{() => name()}</Marked>
export const twoDeep = <div>{() => () => name()}</div>
export const inList = <div>{() => [1, () => name(), <i>y</i>]}</div>

// @ts-expect-error an object is no child
export const object = <Provider>{() => ({ a: 1 })}</Provider>
// @ts-expect-error neither is a Date
export const date = <Marked>{() => new Date()}</Marked>
