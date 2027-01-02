import { h, mergeProps, nativeCompat, splitProps, useContext } from '@pyreon/core'
import { PKG_NAME } from '../constants'
import { RowContext } from '../context'
import type { ElementFn } from '../types'
import useGridContext from '../useContext'
import { gridElement, isLive, omitCtxKeys } from '../utils'
import Styled from './styled'

/**
 * Col (column) component that reads grid settings from RowContext
 * (columns, gap, gutter) and calculates its own width as a fraction
 * of the total columns. Supports responsive size, padding, and visibility.
 */

/* v8 ignore next — production branch not exercised in tests */
const DEV_PROPS: Record<string, string> = process.env.NODE_ENV !== 'production' ? { 'data-coolgrid': 'col' } : {}

const Component: ElementFn<
  [
    'containerWidth',
    'width',
    'rowComponent',
    'rowCss',
    'colCss',
    'colComponent',
    'columns',
    'gap',
    'gutter',
    'contentAlignX',
  ]
> = (props) => {
  const [own, rest] = splitProps(props, ['children', 'component', 'css'])
  const grid = useGridContext(rest, useContext(RowContext))
  const styles = () => ({
    columns: grid.columns,
    gap: grid.gap,
    size: grid.size,
    padding: grid.padding,
    extraStyles: own.css ?? grid.colCss,
  })
  const live = isLive(own, 'css') || isLive(grid, 'columns', 'gap', 'size', 'padding', 'colCss')

  // `h` with `mergeProps`, not a JSX spread: the spread in the built package
  // copies values, which would freeze every live prop (`class`, `id`, `aria-*`).
  return h(
    Styled,
    mergeProps(omitCtxKeys(rest), {
      as: own.component ?? rest.as ?? grid.colComponent,
      $element: gridElement(styles, live),
      ...DEV_PROPS,
      children: own.children,
    }),
  )
}

const name = `${PKG_NAME}/Col`


// Branding rides the PURE export expression — a bare top-level
// `Component.x = y` assignment is an unremovable side effect that pins every
// component in the package into every consumer bundle (measured on
// @pyreon/elements: importing just <Portal> paid the whole 7.5KB gz; PR ref
// in elements/src/Portal/component.tsx).
//
// `nativeCompat`, as for Row: in an app for React or Preact the body runs once, and another `size` changes the styles in
// place. Run again, it would hand down other styles, and what stands in the column would start new.
export default /* @__PURE__ */ nativeCompat(
  /* @__PURE__ */ Object.assign(Component, {
    displayName: name,
    pkgName: PKG_NAME,
    PYREON__COMPONENT: name,
  }),
)
