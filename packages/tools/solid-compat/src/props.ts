/** Props that stay live: a live prop is a getter, and moves on as one. */
import { createMemo } from './primitives'

/** `$PROXY in props`: they may have other names later, so what is made of them asks them each time. Solid has it under this name. */
export const $PROXY = Symbol('solid-proxy')

export const mayHaveOthers = (props: unknown): boolean => typeof props === 'object' && props !== null && $PROXY in props

/** Props that ask for each value, and for their names. */
function askingProps(get: (key: PropertyKey) => unknown, names: () => readonly PropertyKey[]): object {
  return new Proxy(
    {},
    {
      get: (_target, key, receiver) => (key === $PROXY ? receiver : get(key)),
      has: (_target, key) => key === $PROXY || names().includes(key),
      ownKeys: () => [...names()] as (string | symbol)[],
      getOwnPropertyDescriptor: (_target, key) =>
        names().includes(key) ? { get: () => get(key), enumerable: true, configurable: true } : undefined,
      set: () => true,
      deleteProperty: () => true,
    },
  )
}

/** The props in the value of a source: `{...(isOpen() && { title })}` gives none with `false`, and so do `0` and a text. */
export const propsIn = (value: unknown): object => (typeof value === 'object' && value !== null ? value : {})

// ─── mergeProps ──────────────────────────────────────────────────────────────

/** The props of what `mergeProps` takes: props, a function that returns them, or nothing. */
type PropsOf<S> = S extends () => infer R ? PropsOf<R> : S extends object ? S : object

/** `B` over `A`, which stays where `B` may be `undefined`. */
type Merged<A, B> = Omit<A, keyof B> & {
  [K in keyof B]-?: undefined extends B[K] ? Exclude<B[K], undefined> | (K extends keyof A ? A[K] : undefined) : B[K]
}

export type MergeProps<T extends readonly unknown[]> = T extends readonly [infer Only]
  ? PropsOf<Only>
  : T extends readonly [...infer Before, infer Last]
    ? Merged<MergeProps<Before>, PropsOf<Last>>
    : object

/** A live prop is a getter: it moves on as one. */
function copyProp(target: object, key: PropertyKey, { get, value }: PropertyDescriptor): void {
  Object.defineProperty(target, key, {
    ...(get ? { get } : { value, writable: true }),
    enumerable: true,
    configurable: true,
  })
}

/** A prop over `before`, which stays while the prop is `undefined`. */
function overProp(source: object, prop: PropertyDescriptor, before: PropertyDescriptor | undefined): PropertyDescriptor {
  const get = prop.get?.bind(source)
  if (!get) return before && prop.value === undefined ? before : prop
  if (!before) return { get }

  return {
    get: () => {
      const value = get()
      if (value !== undefined) return value

      return before.get ? before.get() : before.value
    },
  }
}

export function merge(sources: readonly unknown[]): object {
  const target = {}
  for (const source of sources) {
    if (typeof source !== 'object' || source === null) continue
    for (const key of Reflect.ownKeys(source)) {
      const prop = Object.getOwnPropertyDescriptor(source, key)
      if (prop) copyProp(target, key, overProp(source, prop, Object.getOwnPropertyDescriptor(target, key)))
    }
  }

  return target
}

/**
 * Solid-compatible `mergeProps`: the props of all sources, the last one first.
 * One that is `undefined` leaves the prop of the source before it, so defaults
 * hold. A live prop stays live, and a source may be a function.
 */
export function mergeProps<T extends readonly unknown[]>(...sources: [...T]): MergeProps<T> {
  if (!sources.some((source) => typeof source === 'function' || mayHaveOthers(source))) return merge(sources) as MergeProps<T>
  const reads = sources.map((source) => (typeof source === 'function' ? createMemo(source as () => unknown) : () => source))
  const all = (): object[] => reads.map((read) => propsIn(read()))
  const get = (key: PropertyKey): unknown => {
    for (const read of reads.toReversed()) {
      const value = (propsIn(read()) as Record<PropertyKey, unknown>)[key]
      if (value !== undefined) return value
    }

    return undefined
  }

  return askingProps(get, () => [...new Set(all().flatMap((source) => Reflect.ownKeys(source)))]) as MergeProps<T>
}

// ─── splitProps ──────────────────────────────────────────────────────────────

type Names<T> = readonly (keyof T)[]

export type SplitProps<T, K extends readonly Names<T>[]> = [
  ...{ [At in keyof K]: Pick<T, K[At][number]> },
  Omit<T, K[number][number]>,
]

/**
 * Solid-compatible `splitProps`: one object for each list of names, and one
 * with the other props. A name that is in two lists goes to the first.
 */
export function splitProps<T extends object, K extends [Names<T>, ...Names<T>[]]>(
  props: T,
  ...lists: K
): SplitProps<T, K> {
  if (process.env.NODE_ENV !== 'production' && !lists.every(Array.isArray)) {
    throw new TypeError(
      "[Pyreon] splitProps takes a list of names for each part, as in Solid: splitProps(props, ['a', 'b']) or splitProps(props, ['a'], ['b']).",
    )
  }
  if (mayHaveOthers(props)) {
    const partOf = (key: PropertyKey): number => {
      const at = lists.findIndex((names) => names.includes(key as keyof T))

      return at < 0 ? lists.length : at
    }

    return [...lists, null].map((_names, part) =>
      askingProps(
        (key) => (partOf(key) === part ? props[key as keyof T] : undefined),
        () => Reflect.ownKeys(props).filter((key) => partOf(key) === part),
      ),
    ) as SplitProps<T, K>
  }
  const parts: object[] = [...lists, null].map(() => ({}))
  const descriptors = Object.getOwnPropertyDescriptors(props)
  for (const key of Reflect.ownKeys(descriptors)) {
    const desc = (descriptors as PropertyDescriptorMap)[key as string]
    if (!desc) continue
    const at = lists.findIndex((names) => names.includes(key as keyof T))
    copyProp(parts.at(at) as object, key, desc)
  }

  return parts as SplitProps<T, K>
}
