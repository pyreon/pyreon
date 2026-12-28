/**
 * Type-only fixture: the `Provider` of a context as a JSX tag. Checked by
 * `tsc --noEmit`; no test imports it.
 */
import { createContext, useContext } from '../index'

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

const User = createContext<{ name: string }>()

export const noUser = <User.Provider value={undefined}>text</User.Provider>
export const user = <User.Provider value={{ name: 'Ada' }}>text</User.Provider>
export const userName = (): string | undefined => useContext(User)?.name
export const theme = (): string => useContext(Theme)

// @ts-expect-error a context without a default has no value where no Provider is above
export const uncheckedName = (): string => useContext(User).name

// @ts-expect-error `value` has the type of the context, or is undefined
export const wrongUser = <User.Provider value="Ada">text</User.Provider>

// @ts-expect-error a context with a default takes no undefined
export const undefinedTheme = <Theme.Provider value={undefined}>text</Theme.Provider>
