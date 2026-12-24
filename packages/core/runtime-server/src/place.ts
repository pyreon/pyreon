import { _entered, _isVNode } from '@pyreon/core/internal'
import { Fragment } from '@pyreon/core'

/**
 * A place in the page where the next node goes. An async component writes how
 * many components were entered there before it, counting those that rendered
 * nothing, into its start marker: `<!--$pas2-->`, without a number for none.
 * The browser enters the same components while its cursor stands on that marker,
 * so it knows whose range it is, whatever each of them renders there (#5483).
 */
export interface Place {
  entered: number
}

/** What both renderers wait for: anything with a `then`, not only a `Promise` of this realm. */
export function isThenable(node: unknown): node is PromiseLike<unknown> {
  return node != null && typeof (node as { then?: unknown }).then === 'function'
}

/**
 * Whether components may be entered at the place of `node` itself, not inside a
 * node it writes. What a promise brings is not known yet.
 */
export function entersComponents(node: unknown): boolean {
  if (typeof node !== 'object' || node === null) return false

  return (
    Array.isArray(node) ||
    isThenable(node) ||
    (_isVNode(node) && (typeof node.type === 'function' || node.type === Fragment))
  )
}

/** The place of what a component of `type` rendered, when it was the first one at its own. */
export function placeIn(type: unknown, output: unknown): Place | undefined {
  return entersComponents(output) ? { entered: _entered(type, 0) } : undefined
}

/**
 * Whitespace is not a node for hydration (`firstReal` in runtime-dom), so the
 * place stays the same behind it. A long string is no whitespace: looking into
 * it would copy the page that was joined so far.
 */
export function isBlank(html: string): boolean {
  return html.length < 64 && blanksOf(html) === html.length
}

/** Space, or one of `\t \n \f \r`. By its code: this is asked for every text. */
const isBlankCode = (code: number): boolean => code === 32 || (code >= 9 && code <= 13 && code !== 11)

/** How many blank characters `html` starts with. */
function blanksOf(html: string): number {
  let at = 0
  while (at < html.length && isBlankCode(html.charCodeAt(at))) at++

  return at
}

const START = '<!--$pas'
const END = '-->'

/**
 * The number of a place that nobody kept, which stays lost whatever is added.
 * Too low a number is the harmful mistake: a component in front takes the
 * range, and the async one stays on the page without its signals and handlers,
 * without a message. A range with this number is nobody's: an async component
 * takes it by its position, and one that is not async in the browser is
 * rendered again.
 */
export const LOST = Number.NaN

export function asyncStart(entered: number): string {
  // The order matters: reading `process.env` is slow in Node.
  if (Number.isNaN(entered) && process.env.NODE_ENV !== 'production') {
    throw new Error(
      '[Pyreon] The server render went on after a wait without the place it was at. This is a bug in ' +
        '@pyreon/runtime-server, not in the page: a render goes on through goOn() only. Please report it with ' +
        'the component that waited.',
    )
  }

  return `${START}${entered === 0 ? '' : entered}${END}`
}

/** `html` that was rendered on its own, behind `entered` components at the same place. */
export function behind(html: string, entered: number): string {
  if (entered === 0) return html
  const at = blanksOf(html)
  if (!html.startsWith(START, at)) return html
  const from = at + START.length
  const to = html.indexOf(END, from)

  return html.slice(0, at) + asyncStart(Number(html.slice(from, to)) + entered) + html.slice(to + END.length)
}
