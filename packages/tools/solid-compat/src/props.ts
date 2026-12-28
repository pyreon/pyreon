/** Props that stay live: a live prop is a getter, and moves on as one. */
import { createMemo } from './primitives'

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
  if (!sources.some((source) => typeof source === 'function')) return merge(sources) as MergeProps<T>
  const merged = createMemo(() => merge(sources.map((source) => (typeof source === 'function' ? source() : source))))

  return new Proxy(
    {},
    {
      get: (_target, key) => Reflect.get(merged(), key),
      has: (_target, key) => key in merged(),
      ownKeys: () => Reflect.ownKeys(merged()),
      getOwnPropertyDescriptor: (_target, key) => Object.getOwnPropertyDescriptor(merged(), key),
    },
  ) as MergeProps<T>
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
