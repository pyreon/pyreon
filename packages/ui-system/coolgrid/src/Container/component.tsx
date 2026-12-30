import { h, mergeProps, nativeCompat, provide, splitProps, useContext } from '@pyreon/core'
import { context } from '@pyreon/unistyle'
import { PKG_NAME } from '../constants'
import ContainerContext from '../context/ContainerContext'
import type { ElementFn } from '../types'
import useGridContext from '../useContext'
import { gridElement, isLive, omitCtxKeys } from '../utils'
import { getContainerWidth } from './utils'
import Styled from './styled'

/**
 * Container component that establishes the outermost grid boundary.
 * Resolves grid config from the theme, provides it to descendant Row/Col
 * components via ContainerContext, and renders a styled wrapper with
 * responsive max-width.
 */

/* v8 ignore next — production branch not exercised in tests */
const DEV_PROPS: Record<string, string> = process.env.NODE_ENV !== 'production' ? { 'data-coolgrid': 'container' } : {}

const Component: ElementFn<['containerWidth']> = (props) => {
  const [own, rest] = splitProps(props, ['children', 'component', 'css', 'width'])
  const getTheme = useContext(context)
  const styles = () => {
    const { width } = own
    const widths = getContainerWidth({}, getTheme().theme)

    return {
      width: typeof width === 'function' ? width(widths as Record<string, any>) : width || widths,
      extraStyles: own.css,
    }
  }
  // A function may read a signal too.
  const live = isLive(own, 'css', 'width') || typeof own.width === 'function'

  provide(ContainerContext, useGridContext(rest))

  // `h` with `mergeProps`, not a JSX spread: the spread in the built package
  // copies values, which would freeze every live prop (`class`, `id`, `aria-*`).
  return h(
    Styled,
    mergeProps(omitCtxKeys(rest), {
      as: own.component,
      $element: gridElement(styles, live),
      ...DEV_PROPS,
      children: own.children,
    }),
  )
}

const name = `${PKG_NAME}/Container`


// Mark as native — compat-mode jsx() runtimes skip wrapCompatComponent so
// Container's provide(ContainerContext, ...) reaches descendant Row/Col.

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