import { _fromOtherCopy } from '@pyreon/core/internal'

/** What to say in development about an element that is not rendered, mounted or hydrated. */
export function invalidTypeMessage(type: unknown): string {
  return (
    _fromOtherCopy(type) ??
    `[Pyreon] Invalid VNode type: expected a string tag or component function, ` +
    `received ${typeof type} (${String(type)}). ` +
    `This usually means you passed an object or class instead of a component function.`
  )
}
