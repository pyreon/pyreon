import type { MiddlewareContext } from './middleware'

/** A change to `ctx.locals`: the properties to set, and the keys to remove. */
export interface LocalsChange {
  set: PropertyDescriptorMap
  gone: readonly PropertyKey[]
}

/** The properties of `props` whose key passes `test`. Works on descriptors, so no getter runs, and on symbol keys too. */
export function pickProperties(props: PropertyDescriptorMap, test: (key: string) => boolean): PropertyDescriptorMap {
  // TypeScript has no symbol index for a descriptor map; every own key is there at run time.
  const keys = (Reflect.ownKeys(props) as string[]).filter(test)

  return Object.fromEntries(keys.map((key) => [key, props[key] as PropertyDescriptor]))
}

/**
 * Change `ctx.locals`. On the same object, so code that holds it sees the
 * change. On a new one, with the same prototype, when middleware made this one
 * refuse it: it is frozen or sealed, or has a property that cannot be deleted.
 */
export function changeLocals(ctx: MiddlewareContext, { set, gone }: LocalsChange): void {
  const { locals } = ctx
  const now = Object.getOwnPropertyDescriptors(locals)
  const took =
    Object.isExtensible(locals) &&
    gone.every((key) => Reflect.deleteProperty(locals, key)) &&
    (Reflect.ownKeys(set) as string[]).every((key) => Reflect.defineProperty(locals, key, set[key] as PropertyDescriptor))
  if (took) return
  const rest = pickProperties(now, (key) => !gone.includes(key))
  ctx.locals = Object.create(Object.getPrototypeOf(locals), { ...rest, ...set })
}
