/**
 * Type-only fixture: the `Provider` of a context as a JSX tag. Checked by
 * `tsc --noEmit`; no test imports it.
 */
import { createContext } from '../index'

const Theme = createContext('light')

export const one = (
  <Theme.Provider value="dark">
    <p>one child</p>
  </Theme.Provider>
)

export const several = (
  <Theme.Provider value="dark">
    <p>first</p>
    <p>second</p>
  </Theme.Provider>
)

export const nested = (
  <Theme.Provider value="dark">
    <Theme.Provider value="light">text</Theme.Provider>
  </Theme.Provider>
)

// @ts-expect-error `value` is required
export const withoutValue = <Theme.Provider>text</Theme.Provider>

// @ts-expect-error `value` has the type of the context
export const wrongValue = <Theme.Provider value={1}>text</Theme.Provider>
