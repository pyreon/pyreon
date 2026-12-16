// An array method that changes its receiver (`xs.reverse()`, `xs.push(v)`, `o.items.sort(cmp)`) lowers IN PLACE when
// the receiver is a place the native code can write: an access chain rooted at a name (`xs`, `o.items`, `rows[i]`).
// The web changes the one array every holder shares; a copying lowering (`Array(xs.reversed())`) is right only for a
// receiver no one else holds (`[...xs].reverse()`, `s.split('').reverse()`), and as a statement it did nothing at all
// (#5160). Who else holds the receiver is `value-alias.ts`'s question: it names every write it cannot prove reaches
// the only copy, these included (`write-sites.ts`).
//
// What each call gives back is the web's as well (#5150): `push` / `unshift` the new length, `pop` / `shift` the
// removed element (or `undefined`), `reverse` / `sort` / `fill` the array itself.

import type { ExprIR } from './types'

/** The in-place methods PMTC lowers on a place receiver (`splice` and `copyWithin` stay named, see unlowered-props.ts). */
export const IN_PLACE_METHODS: ReadonlySet<string> = new Set(['push', 'unshift', 'pop', 'shift', 'reverse', 'sort', 'fill'])

/** Methods whose result is the receiver itself: a value use of the result is a value use of the receiver. */
export const RECEIVER_RESULT_METHODS: ReadonlySet<string> = new Set(['reverse', 'sort', 'fill', 'copyWithin'])

/** Methods whose result hands on elements of the receiver (`pop` / `shift` one, `splice` the removed ones). */
export const ELEMENT_RESULT_METHODS: ReadonlySet<string> = new Set(['pop', 'shift', 'splice'])

/**
 * Whether `e` is a place an in-place method can write and read again: a name, or a chain of plain (not optional)
 * property reads and ARRAY indexes by a name or a literal on one (`arrayIndex` says whether an index reads an array; a
 * `Record` entry is an optional native dictionary read). Re-readable, so the value forms may name it twice
 * (`{ xs.append(v); return xs.count }()`) without evaluating anything twice.
 */
export function isInPlaceReceiver(e: ExprIR, arrayIndex: (x: Extract<ExprIR, { kind: 'index' }>) => boolean): boolean {
  switch (e.kind) {
    case 'identifier':
      return true
    case 'paren':
      return isInPlaceReceiver(e.inner, arrayIndex)
    case 'member':
      return e.optional !== true && isInPlaceReceiver(e.object, arrayIndex)
    case 'index':
      return (
        e.optional !== true &&
        (e.index.kind === 'identifier' || (e.index.kind === 'literal' && typeof e.index.value === 'number')) &&
        arrayIndex(e) &&
        isInPlaceReceiver(e.object, arrayIndex)
      )
    default:
      return false
  }
}

/** A named warning for an in-place method whose receiver cannot be written in place on `target`. */
export function inPlaceReceiverWarning(method: string, receiver: string, target: 'Swift' | 'Kotlin', why: string): string {
  return (
    `\`${receiver}.${method}(…)\` changes the array in place on the web, but ${why}, so it does not lower in place on ` +
    `${target}. Change a local array instead (\`const xs = [...${receiver}]\`) and assign it back.`
  )
}

/** A `push` / `unshift` whose result is used, on a receiver that does not lower in place. */
export function pushValueWarning(method: string, receiver: string): string {
  return (
    `The result of \`${receiver}.${method}(…)\` is used as a value. On the web it is the array's new length; on a ` +
    `receiver that is not a local array or a field of one, Swift's \`append\` returns nothing and Kotlin's \`add\` ` +
    `returns \`true\`, so it does not lower. Call \`.${method}(…)\` as its own statement and read \`.length\` after it.`
  )
}
