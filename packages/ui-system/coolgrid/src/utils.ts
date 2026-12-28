import { omit } from '@pyreon/ui-core'
import { CONTEXT_KEYS } from './constants'
import type { Obj } from './types'

/** Checks whether a value is a finite number. */
export const isNumber = (value: unknown): value is number => Number.isFinite(value)

/** Checks whether a value is a finite number greater than zero. */
export const hasValue = (value: unknown): boolean => isNumber(value) && value > 0

/**
 * A CSS-variables-mode value — a `var(…)`/`calc(…)` reference string produced
 * by the cssVariables theming mode (unistyle's `themeToCssVars` leaves /
 * rocketstyle's mode pairs). Grid math can't run JS arithmetic on these;
 * the styled helpers express the same split with native CSS `calc()`.
 */
export const isCssVarValue = (value: unknown): value is string =>
  typeof value === 'string' && (value.startsWith('var(') || value.startsWith('calc('))

/**
 * Determines if a column should be visible. A column is visible when its
 * size is undefined (auto) or a non-zero number. Size 0 hides the column.
 */
export const isVisible = (value: unknown): boolean =>
  (isNumber(value) && value !== 0) || value === undefined

/** Returns true when both size and columns are positive numbers, indicating an explicit width can be calculated. */
type HasWidth = (size: unknown, columns: unknown) => boolean
export const hasWidth: HasWidth = (size, columns) => !!(hasValue(size) && hasValue(columns))

type IsLive = (values: object, ...keys: string[]) => boolean

/** True when one of these values can change: a prop that reads a signal is a getter. */
export const isLive: IsLive = (values, ...keys) =>
  keys.some((key) => Object.getOwnPropertyDescriptor(values, key)?.get !== undefined)

type GridStyles = Obj & { extraStyles?: unknown }

// Per css object (or `NO_CSS`), so an entry goes with the css it was made for.
const sharedStyles = new WeakMap<object, Map<string, GridStyles>>()
const NO_CSS = {}
const MAX_SHARED = 256

type GridElement = (styles: () => GridStyles, live: boolean) => GridStyles | (() => GridStyles)

/**
 * The styles of a component for `styled()`, as its `$element` prop. Equal styles
 * are one object: `styled()` keeps the class of each object, so the second
 * column of a size takes the class of the first.
 *
 * With a value that can change it is a function, which `styled()` calls again
 * after each change.
 */
export const gridElement: GridElement = (styles, live) => {
  if (live) return styles
  const own = styles()
  const { extraStyles, ...values } = own
  const css = Object(extraStyles) === extraStyles ? (extraStyles as object) : NO_CSS
  let shared = sharedStyles.get(css)
  if (!shared) sharedStyles.set(css, (shared = new Map()))
  const key = JSON.stringify(css === NO_CSS ? own : values)
  const known = shared.get(key)
  if (known) return known
  // Styles that change all the time start over; the class is worked out again.
  if (shared.size === MAX_SHARED) shared.clear()
  shared.set(key, own)

  return own
}

/** Strips grid context keys from a props object so they are not forwarded to the DOM element. */
type OmitCtxKeys = (props?: Record<string, any>) => ReturnType<typeof omit>
export const omitCtxKeys: OmitCtxKeys = (props) => omit(props, CONTEXT_KEYS)
