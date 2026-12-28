/**
 * The parts of Pyreon's hooks that last over the runs of a body: see `_lasting` in `@pyreon/reactivity`. Every layer runs a body
 * again in a way of its own, so it brings how to make a value that outlives the run, and says when a run is on the page.
 */
import { type EffectScope, type Signal, signal } from '@pyreon/reactivity'
import { _currentScope } from '@pyreon/reactivity/internal'
import type { VNode } from './types'
import { _isVNode } from './vnode-mark'

export interface Part {
  hook: unknown
  value: unknown
  scope: EffectScope
  /** What the run on the page gave to the hook. */
  now: Signal<unknown>
  /** As `now`, but another run changes it only when one can see it: made for the first who asks. */
  changed?: Signal<unknown>
  /** What the last run gave to it: that one may not be shown. */
  next: unknown
  /** The hook is this part and nothing else, such as a form: a body that calls it has set something up. */
  whole: boolean
}

/** What a layer keeps for one component. */
export interface PartsHolder {
  parts?: Part[]
  /** Those of a run whose content is not in place yet. */
  nextParts?: Part[] | null | undefined
}

/** A hook, or a list of it and what it is for (an editor and its signal): another member is another part. */
const isSameHook = (a: unknown, b: unknown): boolean =>
  a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((member, at) => member === b[at]))

/** Give the parts of the run on the page to the body in `scope`, and collect the ones it asks for. */
export function _lendParts(x: PartsHolder, scope: EffectScope, outlive: <T>(make: () => T) => { value: T; scope: EffectScope }): Part[] {
  const parts: Part[] = []
  const nth = (list: Part[], hook: unknown): Part[] => list.filter((part) => isSameHook(part.hook, hook))
  const lend = <A, T>(hook: unknown, next: A, make: (now: () => A, last: () => A, made: Part) => T, whole = true, renews = false): Part & { value: T } => {
    let part = nth(x.parts ?? [], hook)[nth(parts, hook).length]
    if (part && !(renews && !looksSame(part.next, next))) part.next = next
    else {
      const now = signal<unknown>(next)
      const made = { hook, now, next, whole } as Part
      // A body that runs sees what it gave itself, or its content would show the options of the run before it.
      const last = (): unknown => (_currentScope()?._last ? made.next : now.peek())
      part = Object.assign(made, outlive(() => make(now as unknown as () => A, last as () => A, made)))
    }
    parts.push(part)

    return part as Part & { value: T }
  }
  scope._last = (hook, next, make) => lend(hook, next, make, false).value
  scope._lastWith = (hook, options, make, renews) => {
    const { value } = lend(
      hook,
      options,
      (now, last, made) => {
        const changed = () => (made.changed ??= signal(made.now.peek()))() as typeof options

        return make(newest(last, options), now, changed)
      },
      true,
      renews,
    )

    return value
  }
  scope._lastOn = (hook, options, make, start) => {
    const { value } = lend(hook, options, () => {
      let given: unknown
      let use!: Parameters<Parameters<typeof make>[0]>[0]
      let effect: { scope: EffectScope } | undefined
      const end = (): void => effect?.scope.dispose()
      _currentScope()!.add(end)
      // The options of another run get an effect of their own, which runs here and now.
      const bring = (next: typeof options): void => {
        if (next === given) return
        given = next
        end()
        effect = outlive(() => start(next, use))
      }
      const result = make((does) => {
        use = does
        bring(options)
      })

      return { bring, result }
    })
    value.bring(options)

    return value.result
  }

  return parts
}

const isPlain = (value: unknown): value is object => {
  const proto = typeof value === 'object' && value !== null && Object.getPrototypeOf(value)

  return proto === Object.prototype || proto === null
}

/** An object with a function in it, such as the validators of a form. Data is handed on as it is. */
const holdsCalls = (value: unknown): boolean => isPlain(value) && Object.values(value).some((held) => typeof held === 'function')

/**
 * Whether two runs gave the same, as far as one can see it. A body makes new objects and functions in each run: an object is
 * compared by what is in it, and a function by its name, because the one of the last run is the one that is called.
 */
function looksSame(a: unknown, b: unknown, met = new Set<unknown>()): boolean {
  // One that holds itself is being compared already.
  if (Object.is(a, b) || met.has(a)) return true
  if (typeof a === 'function' && typeof b === 'function') return a.name === b.name
  const isList = Array.isArray(a)
  if (isList !== Array.isArray(b) || !(isList || isPlain(a)) || !(isList || isPlain(b))) {
    // An element of the page or an instance of a class is itself and no other one.
    return a instanceof Date && b instanceof Date && a.getTime() === b.getTime()
  }
  // A component is itself too: in a built app two of them may have one name.
  if (_isVNode(a) && a.type !== (b as VNode).type) return false
  met.add(a)
  const [was, is] = [a, b] as [Record<string, unknown>, Record<string, unknown>]
  const names = Object.keys(was)
  const isSame = names.length === Object.keys(is).length && names.every((name) => Object.hasOwn(is, name) && looksSame(was[name], is[name], met))
  met.delete(a)

  return isSame
}

/**
 * What stands for the options of a hook, whichever run gave them: `last()` are the newest ones, `first` those of the run that
 * made the part. A function it answers with stays the same one, so a hook can keep it.
 */
function newest<O>(last: () => O, first: O): O {
  if (typeof first === 'function') {
    // A signal is a function with members. They too are those of the last run.
    const member = (name: PropertyKey): unknown => {
      const call = last() as object | undefined
      const value: unknown = call && Reflect.get(call, name)

      return typeof value === 'function' ? value.bind(call) : value
    }

    // The target is empty here as well: a proxy may not hide what is fixed on its target.
    return new Proxy((() => {}) as typeof first, {
      apply(_, self, args) {
        const call: unknown = last()

        // The last run may have left an optional one out.
        return typeof call === 'function' ? Reflect.apply(call, self, args) : undefined
      },
      get: (_, name) => member(name),
      has: (_, name) => name in ((last() as object | undefined) ?? {}),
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
  for (const { now, next, changed } of nextParts) {
    now.set(next)
    if (changed && !looksSame(changed.peek(), next)) changed.set(next)
  }
}
