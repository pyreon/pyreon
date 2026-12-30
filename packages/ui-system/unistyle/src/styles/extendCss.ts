import { config } from '@pyreon/ui-core'

type Css = typeof config.css

export type ExtendCss = (
  styles: ((css: Css) => string | ReturnType<Css>) | string | null | undefined,
) => string | ReturnType<Css>

/**
 * The CSS of an `extendCss` / `css` value: text as it is, or a callback that is
 * given the `css` tag. The tag of the engine, not a plain string join: a
 * function inside (`${(p) => p.theme.color}`) has to reach the engine, which
 * calls it with the props of the element.
 */
const extendCss: ExtendCss = (styles) => {
  if (!styles) return ''
  return typeof styles === 'function' ? styles(config.css) : styles
}

export default extendCss
