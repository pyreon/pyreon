import { isEmpty, type PyreonTheme } from '@pyreon/ui-core'
import { enrichTheme } from '../enrichTheme'
import defaults from './breakpoints'
import { isBreakpointMap } from './isBreakpointMap'

type Ready = NonNullable<PyreonTheme['__PYREON__']>

/** A list, or a map with the name of a breakpoint in it. */
const isPerBreakpoint = (value: unknown, breakpoints: object): boolean => {
  if (typeof value !== 'object' || value === null) return false
  if (Array.isArray(value)) return value.length > 0

  return isBreakpointMap(value) && Object.keys(value).some((name) => Object.hasOwn(breakpoints, name))
}

// Theme -> what `enrichTheme` needs to know of it. The object is the key of
// `enrichTheme`'s own memo, so each theme keeps one set of media helpers. An
// entry goes with its theme.
const sources = new WeakMap<object, PyreonTheme>()
let warned = false

/**
 * The breakpoints for a theme that `makeItResponsive` cannot read them from:
 * it has none (the default set applies), or nobody enriched it (its own apply).
 * `undefined` when `own` has single values only, which need no breakpoints.
 */
export const breakpointsFor = (theme: PyreonTheme, own: Record<string, unknown>): Ready | undefined => {
  const missing = isEmpty(theme.breakpoints)
  const breakpoints = missing ? defaults.breakpoints : theme.breakpoints!
  const key = Object.keys(own).find((name) => isPerBreakpoint(own[name], breakpoints))
  if (key === undefined) return undefined

  if (process.env.NODE_ENV !== 'production' && missing && !warned) {
    warned = true
    const list = Object.entries(breakpoints).map((entry) => entry.join(' '))
    console.warn(
      `[Pyreon] A style has a value per breakpoint (\`${key}\`), and the theme has no \`breakpoints\`. ` +
        `The default ones apply: ${list.join(', ')}. To choose your own, add \`breakpoints: { … }\` to the theme ` +
        'of <PyreonUI>. To keep these, spread `breakpoints` from "@pyreon/unistyle" into it: ' +
        '`theme={{ ...breakpoints, … }}`.',
    )
  }

  let source = sources.get(theme)
  if (source === undefined) {
    source = { rootSize: theme.rootSize ?? defaults.rootSize, breakpoints }
    sources.set(theme, source)
  }

  return enrichTheme(source).__PYREON__
}
