/**
 * The parts of Pyreon's hooks that last over the runs of a body: see `_lasting` in `@pyreon/reactivity`. Every layer runs a body
 * again in a way of its own, so it brings how to make a value that outlives the run, and says when a run is on the page.
 */
import { type EffectScope, type Signal, signal } from '@pyreon/reactivity'

export interface Part {
  hook: unknown
  value: unknown
  scope: EffectScope
  /** What the run on the page gave to the hook. */
  now: Signal<unknown>
  /** What the last run gave to it: that one may not be shown. */
  next: unknown
}

/** What a layer keeps for one component. */
export interface PartsHolder {
  parts?: Part[]
  /** Those of a run whose content is not in place yet. */
  nextParts?: Part[] | null | undefined
}

/** Give the parts of the run on the page to the body in `scope`, and collect the ones it asks for. */
export function _lendParts(x: PartsHolder, scope: EffectScope, outlive: <T>(make: () => T) => { value: T; scope: EffectScope }): Part[] {
  const parts: Part[] = []
  const nth = (list: Part[], hook: unknown): Part[] => list.filter((part) => part.hook === hook)
  scope._last = (hook, next, make) => {
    let part = nth(x.parts ?? [], hook)[nth(parts, hook).length]
    if (part) part.next = next
    else {
      const now = signal<unknown>(next)
      part = { hook, now, next, ...outlive(() => make(now as unknown as () => typeof next)) }
    }
    parts.push(part)

    return part.value as ReturnType<typeof make>
  }

  return parts
}

/** End the parts that are not in `others`. */
export function _endParts(parts: Part[], others: Part[] = []): void {
  for (const part of parts) if (!others.includes(part)) part.scope.dispose()
}

/** The content of a run with `parts` comes next. One that was to come before it is not shown. */
export function _nextParts(x: PartsHolder, parts: Part[]): void {
  if (x.nextParts) _endParts(x.nextParts, [...(x.parts ?? []), ...parts])
  x.nextParts = parts
}

/** The run is on the page: its parts are the ones that last, and see what it gave them. */
export function _showParts(x: PartsHolder): void {
  const { nextParts } = x
  x.nextParts = null
  if (!nextParts) return
  _endParts(x.parts ?? [], nextParts)
  x.parts = nextParts
  for (const { now, next } of nextParts) now.set(next)
}
