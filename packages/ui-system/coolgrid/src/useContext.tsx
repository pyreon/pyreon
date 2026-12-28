import { useContext } from '@pyreon/core'
import { get } from '@pyreon/ui-core'
import { context } from '@pyreon/unistyle'
import { CONTEXT_KEYS } from './constants'
import { DEFAULT_COLUMNS } from './defaults'
import type { Context, Obj } from './types'
import { isLive } from './utils'

/** The number of columns of a theme: `grid.columns`, `coolgrid.columns`, or 12. */
export const getThemeColumns = (theme?: Obj): unknown =>
  get(theme, 'grid.columns') || get(theme, 'coolgrid.columns') || DEFAULT_COLUMNS

type UseGridContext = (props: Obj, parent?: Obj) => Context

/**
 * The grid values of a component: its own prop, else the value of the
 * component above it (`parent`), else, for `columns`, the one of the theme.
 *
 * A value that can change is a getter of the result, as it is in the props. So
 * the result can be given to the components below as it is, and they follow too.
 */
const useGridContext: UseGridContext = (props, parent = {}) => {
  const getTheme = useContext(context)
  const read = (key: string): unknown => {
    const own = props[key]
    const value = own === undefined ? parent[key] : own

    return value === undefined && key === 'columns' ? getThemeColumns(getTheme().theme as Obj) : value
  }
  const grid: Obj = {}
  for (const key of CONTEXT_KEYS) {
    if (isLive(props, key) || (props[key] === undefined && isLive(parent, key))) {
      Object.defineProperty(grid, key, { get: () => read(key), enumerable: true, configurable: true })
    } else {
      grid[key] = read(key)
    }
  }

  return grid
}

export default useGridContext
