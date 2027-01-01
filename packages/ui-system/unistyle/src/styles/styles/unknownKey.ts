// Development only: a key that names a CSS property and draws nothing.
import camelToKebab from './camelToKebab'

const OLD_NAME = /^border(Width|Style|Color|Radius)(X|Y|Top|Right|Bottom|Left)(Left|Right)?$/

// In no browser. What does the work has a prefix.
const PREFIXED: Record<string, string> = {
  lineClamp: '-webkit-line-clamp',
  boxOrient: '-webkit-box-orient',
  fontSmooth: '-webkit-font-smoothing',
}

// At most the names that `warnUnknownKey` knows: the old ones and what the browser has.
const warned = new Set<string>()

let isCssName: ((name: string) => boolean) | undefined

/** What the browser knows. On a server, or where `supports()` says yes to any name, nothing is known. */
const readCssNames = (): ((name: string) => boolean) => {
  const has = (name: string): boolean => CSS.supports(name, 'inherit')

  return typeof CSS === 'undefined' || !CSS.supports || has('not-a-property') ? () => false : has
}

/**
 * Names a key that draws nothing although it looks like CSS, once for each name.
 * A key that is no CSS property belongs to the component and is never named.
 */
export const warnUnknownKey = (key: string): void => {
  const old = OLD_NAME.exec(key)
  // `WebkitLineClamp` and `webkitLineClamp` → `-webkit-line-clamp`
  const prefixed = Object.hasOwn(PREFIXED, key) ? PREFIXED[key] : undefined
  const name = prefixed ?? camelToKebab(key).replace(/^(?=(?:webkit|moz)-)/, '-')
  if (warned.has(key) || (!old && !prefixed && !(isCssName ??= readCssNames())(name))) return
  warned.add(key)
  const write = old
    ? `\`${key.replace(OLD_NAME, 'border$2$3$1')}\``
    : name.includes('-')
      ? `the CSS name: \`'${name}'\``
      : `it in \`extendCss: '${name}: …;'\``

  if (process.env.NODE_ENV !== 'production') {
    console.warn(`[Pyreon] The style key \`${key}\` draws nothing. Write ${write}.`)
  }
}
