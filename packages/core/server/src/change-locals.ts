import type { MiddlewareContext, RequestLocals } from './middleware'

/**
 * A change to `ctx.locals`, by key: what the property becomes, or `undefined`
 * where it is removed. A descriptor without `value` and `get` changes only
 * what may be done with the property (`writable`, …), not what it holds.
 */
export type LocalsChange = ReadonlyMap<PropertyKey, PropertyChange | undefined>

interface PropertyChange extends PropertyDescriptor {
  /** The getter whose value this is, where a copy (`{ ...ctx.locals }`) made a value out of one. */
  was?: () => unknown
}

const HOLDS = ['value', 'get', 'set'] as const
const ALLOWS = ['writable', 'enumerable', 'configurable'] as const

const same = (a: PropertyDescriptor, b: PropertyDescriptor, parts: readonly (keyof PropertyDescriptor)[]): boolean =>
  parts.every((part) => Object.is(a[part], b[part]))

/** What makes `to` out of `from`. Works on descriptors, so no getter runs. */
export function changeBetween(from: PropertyDescriptorMap, to: PropertyDescriptorMap): LocalsChange {
  const change = new Map<PropertyKey, PropertyChange | undefined>()
  for (const key of Reflect.ownKeys(from)) if (!Object.hasOwn(to, key)) change.set(key, undefined)
  for (const key of Reflect.ownKeys(to)) {
    const before = Object.hasOwn(from, key) ? from[key] : undefined
    const after = to[key] as PropertyDescriptor
    if (before?.get !== undefined && 'value' in after) change.set(key, { ...after, was: before.get })
    else if (before === undefined || !same(before, after, HOLDS)) change.set(key, after)
    else if (!same(before, after, ALLOWS)) {
      change.set(key, Object.fromEntries(ALLOWS.filter((part) => part in after).map((part) => [part, after[part]])))
    }
  }

  return change
}

/** What the property of `locals` at `key`, `now`, is after the change `to`. */
function changed(
  locals: RequestLocals,
  key: PropertyKey,
  now: PropertyDescriptor | undefined,
  to: PropertyChange | undefined,
): PropertyDescriptor | undefined {
  if (to?.was !== undefined && to.was !== now?.get) {
    // The value of a getter this URL does not have: it keeps what it holds itself, as a value, or nothing.
    return now && { ...to, value: Reflect.get(locals, key) }
  }
  if (to === undefined || 'value' in to || 'get' in to) return to
  // Another kind of property than the one that was changed: `writable` says nothing about a getter.
  if (now === undefined || 'writable' in now !== 'writable' in to) return now

  return { ...now, ...to }
}

/** Whether `locals` lets the property at `key`, `now`, become `next`. */
function takes(locals: RequestLocals, now: PropertyDescriptor | undefined, next: PropertyDescriptor | undefined): boolean {
  if (now === undefined) return Object.isExtensible(locals)
  if (now.configurable === true) return true

  // It is there to stay, but may still hold another value.
  return now.writable === true && next !== undefined && same({ ...now, value: next.value }, next, [...HOLDS, ...ALLOWS])
}

/**
 * Change `ctx.locals`. On the same object, so code that holds it sees the
 * change. On a new one, with the same prototype, when middleware closed this
 * one (`closed`), or made a property that cannot change: this one then stays
 * as it is. An object that already is as asked is not touched. Everything that
 * can throw (a getter whose value is taken) comes before the first change.
 */
export function changeLocals(ctx: MiddlewareContext, change: LocalsChange, closed = false): void {
  const { locals } = ctx
  const steps = [...change].flatMap(([key, to]) => {
    const now = Reflect.getOwnPropertyDescriptor(locals, key)
    const next = changed(locals, key, now, to)
    const done = now === undefined || next === undefined ? now === next : same(now, next, [...HOLDS, ...ALLOWS])

    return done ? [] : [{ key, now, next }]
  })
  const took =
    !closed &&
    steps.every(({ now, next }) => takes(locals, now, next)) &&
    steps.every(({ key, next }) =>
      next === undefined ? Reflect.deleteProperty(locals, key) : Reflect.defineProperty(locals, key, next),
    )
  if (took) return
  const other = new Map(steps.map(({ key, next }) => [key, next]))
  const copy = Object.create(Object.getPrototypeOf(locals)) as RequestLocals
  for (const key of new Set([...Reflect.ownKeys(locals), ...other.keys()])) {
    const property = other.has(key) ? other.get(key) : Reflect.getOwnPropertyDescriptor(locals, key)
    if (property !== undefined) Object.defineProperty(copy, key, property)
  }
  ctx.locals = copy
}
