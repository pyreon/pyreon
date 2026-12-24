import { h, mergeProps, nativeCompat, provide, splitProps, useContext } from '@pyreon/core'
import { PKG_NAME } from '../constants'
import { ContainerContext, RowContext } from '../context'
import type { ElementFn } from '../types'
import useGridContext from '../useContext'
import { omitCtxKeys } from '../utils'
import Styled from './styled'

/**
 * Row component that reads inherited config from ContainerContext, merges
 * it with its own props, and provides the resolved grid settings (columns,
 * gap, gutter) to Col children via RowContext. Renders a flex-wrap container
 * with negative margins to offset column gutters.
 */

/* v8 ignore next — production branch not exercised in tests */
const DEV_PROPS: Record<string, string> = process.env.NODE_ENV !== 'production' ? { 'data-coolgrid': 'row' } : {}

const Component: ElementFn<['containerWidth', 'width', 'rowComponent', 'rowCss']> = (props) => {
  const [own, rest] = splitProps(props, ['children', 'component', 'css', 'contentAlignX'])
  const parentCtx = useContext(ContainerContext)

  const {
    columns,
    gap,
    gutter,
    rowComponent,
    rowCss,
    contentAlignX,
    containerWidth,
    size,
    padding,
    colCss,
    colComponent,
  } = useGridContext({ ...parentCtx, ...rest })

  const context = {
    containerWidth,
    size,
    padding,
    colCss,
    colComponent,
    columns,
    gap,
    gutter,
  }

  const finalProps = {
    $coolgrid: {
      contentAlignX: own.contentAlignX || contentAlignX,
      columns,
      gap,
      gutter,
      extraStyles: own.css || rowCss,
    },
  }

  // Provide row context to Col children
  provide(RowContext, context)

  // `h` with `mergeProps`, not a JSX spread: the spread in the built package
  // copies values, which would freeze every live prop (`class`, `id`, `aria-*`).
  return h(
    Styled,
    mergeProps(omitCtxKeys(rest), { as: own.component || rest.as || rowComponent, ...finalProps, ...DEV_PROPS, children: own.children }),
  )
}

const name = `${PKG_NAME}/Row`


// Mark as native — compat-mode jsx() runtimes skip wrapCompatComponent so
// Row's useContext(ContainerContext) read + provide(RowContext, ...) reach
// Pyreon's setup frame.

// ASSIGNMENT + /* @__PURE__ */ form (not a bare statement): inside a built
// lib's shared chunk a bare `nativeCompat(X)` call is an unremovable side
// effect that RETAINS the component body in every consumer bundle that
// never imports it (see runtime-dom's native-compat-treeshake lock). The
// PURE call is droppable exactly when the export is unused; when used it
// returns the SAME fn with the marker applied.
// Branding rides the PURE export expression — a bare top-level
// `Component.x = y` assignment is an unremovable side effect that pins every
// component in the package into every consumer bundle (measured on
// @pyreon/elements: importing just <Portal> paid the whole 7.5KB gz; PR ref
// in elements/src/Portal/component.tsx).
export default /* @__PURE__ */ nativeCompat(
  /* @__PURE__ */ Object.assign(Component, {
    displayName: name,
    pkgName: PKG_NAME,
    PYREON__COMPONENT: name,
  }),
)