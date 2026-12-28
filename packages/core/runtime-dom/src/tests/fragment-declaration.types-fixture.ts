/**
 * Exported values that hold `Fragment`, without a type annotation. The type
 * check runs with `declaration: true` and this package sees only the public
 * names of `@pyreon/core`, as an app or a library does: TypeScript has to be
 * able to write the type of each export into a declaration file.
 */
import { Fragment, h } from '@pyreon/core'

export const parts = { Fragment, h }
export const list = [Fragment]
export const getFragment = () => Fragment
