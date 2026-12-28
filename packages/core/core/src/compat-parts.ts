/**
 * The parts of Pyreon's hooks that last over the runs of a body: see `_lasting` in `@pyreon/reactivity`. Every layer runs a body
 * again in a way of its own, so it brings how to make a value that outlives the run, and says when a run is on the page.
 */
import { computed, type EffectScope, runUntracked, type Signal, signal } from '@pyreon/reactivity'
import { _currentScope } from '@pyreon/reactivity/internal'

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
  const lend = <A, T>(hook: unknown, next: A, make: (now: () => A, last: () => A) => T): Part & { value: T } => {
    let part = nth(x.parts ?? [], hook)[nth(parts, hook).length]
    if (part) part.next = next
    else {
      const now = signal<unknown>(next)
      const made = { hook, now, next } as Part
      // A body that runs sees what it gave itself, or its content would show the options of the run before it.
      const last = (): unknown => (_currentScope()?._last ? made.next : now.peek())
      part = Object.assign(made, outlive(() => make(now as unknown as () => A, last as () => A)))
    }
    parts.push(part)

    return part as Part & { value: T }
  }
  scope._last = (hook, next, make) => lend(hook, next, make).value
  scope._lastWith = (hook, options, make) => lend(hook, options, (now, last) => make(newest(last, options), now)).value
  scope._lastOn = (hook, options, make) => {
    const { now, value } = lend(hook, options, (given) => make(once(given)))
    if (now.peek() !== options) {
      now.set(options)
      runUntracked(value[1])
    }

    return value[0]
  }

  return parts
}

/** What the newest `options` answer, once: the effect of a part has nothing to do for what the body has brought already. */
function once<O>(given: () => () => O): () => O | undefined {
  // Another call could bring other objects.
  const answer = computed(() => given()())
  let told: O | undefined

  return () => {
    const options = answer()
    if (options === told) return undefined

    return (told = options)
  }
}

const isPlain = (value: unknown): value is object => {
  const proto = typeof value === 'object' && value !== null && Object.getPrototypeOf(value)

  return proto === Object.prototype || proto === null
}

/** An object with a function in it, such as the validators of a form. Data is handed on as it is. */
const holdsCalls = (value: unknown): boolean => isPlain(value) && Object.values(value).some((held) => typeof held === 'function')

/**
 * What stands for the options of a hook, whichever run gave them: `last()` are the newest ones, `first` those of the run that
 * made the part. A function it answers with stays the same one, so a hook can keep it.
 */
function newest<O>(last: () => O, first: O): O {
  if (typeof first === 'function') {
    return new Proxy(first, {
      apply(_, self, args) {
        const call: unknown = last()

        // The last run may have left an optional one out.
        return typeof call === 'function' ? Reflect.apply(call, self, args) : undefined
      },
    })
  }
  if (!isPlain(first)) return first
  const held = new Map<PropertyKey, unknown>()
  const all = (): object => (last() as object | undefined) ?? {}
  const read = (name: PropertyKey): unknown => {
    const value: unknown = Reflect.get(all(), name)
    if (typeof value !== 'function' && !holdsCalls(value)) return value
    if (!held.has(name)) held.set(name, newest(() => Reflect.get(all(), name) as unknown, value))

    return held.get(name)
  }

  // The target is empty, so that it may answer with the names of each run.
  return new Proxy({} as typeof first, {
    get: (_, name) => read(name),
    has: (_, name) => name in all(),
    ownKeys: () => Reflect.ownKeys(all()),
    getOwnPropertyDescriptor: (_, name) =>
      Object.hasOwn(all(), name) ? { value: read(name), enumerable: true, configurable: true } : undefined,
  })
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
