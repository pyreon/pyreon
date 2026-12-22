import { _isPlainRecord } from '@pyreon/reactivity/internal'

/**
 * Copy a descriptor onto `target` VERBATIM. A plain writable + enumerable +
 * configurable data property — nearly every prop — is reproduced exactly by
 * an assignment, which costs about half of `Object.defineProperty` on V8 and
 * JSC. Anything else (getters, unusual flags) keeps `defineProperty`;
 * `__proto__` is excluded because assigning it would set the prototype.
 */
const copyVerbatim = (target: Record<string, any>, key: string, d: PropertyDescriptor): void => {
  if (d.writable === true && d.enumerable === true && d.configurable === true && key !== '__proto__') {
    target[key] = d.value
  } else {
    Object.defineProperty(target, key, d)
  }
}

/**
 * Returns a copy of `obj` without the specified keys.
 *
 * Accepts either an array of keys (builds a Set internally) or a
 * pre-built `Set<string>` for hot paths where the same key list is
 * reused across many calls (avoids per-call Set allocation).
 *
 * Copies own property DESCRIPTORS (not values) so that getter-shaped
 * properties — produced by `makeReactiveProps` in `@pyreon/core` for
 * compiler-emitted `<Comp prop={signal()}>` — survive the copy with
 * their reactive subscription intact. For data properties the
 * behaviour is identical to value-copying.
 */
export const omit = <T extends Record<string, any>>(
  obj: T | null | undefined,
  keys?: readonly (string | keyof T)[] | Set<string>,
): Partial<T> => {
  if (obj == null) return {} as Partial<T>
  if (!keys || (keys instanceof Set ? keys.size === 0 : keys.length === 0)) {
    return Object.defineProperties({} as Partial<T>, Object.getOwnPropertyDescriptors(obj))
  }
  const keysSet = keys instanceof Set ? keys : new Set(keys as readonly string[])
  const result: Record<string, any> = {}
  // Same key set as `Object.keys(Object.getOwnPropertyDescriptors(obj))`
  // (own string keys, non-enumerable included), but a descriptor is only
  // read for keys that are kept.
  for (const key of Object.getOwnPropertyNames(obj)) {
    if (!keysSet.has(key)) copyVerbatim(result, key, Object.getOwnPropertyDescriptor(obj, key)!)
  }
  return result as Partial<T>
}

/**
 * Returns a copy of `obj` containing only the specified keys.
 *
 * See `omit` above — same descriptor-preserving semantics: getter-
 * shaped properties survive the copy with reactive subscription
 * intact. For data properties the behaviour is identical to
 * value-copying.
 */
export const pick = <T extends Record<string, any>>(
  obj: T | null | undefined,
  keys?: readonly (string | keyof T)[],
): Partial<T> => {
  if (obj == null) return {} as Partial<T>
  if (!keys || keys.length === 0) {
    return Object.defineProperties(
      {} as Partial<T>,
      Object.getOwnPropertyDescriptors(obj),
    )
  }
  const result: Record<string, any> = {}
  for (const key of keys) {
    const k = key as string
    const descriptor = Object.getOwnPropertyDescriptor(obj, k)
    if (descriptor) copyVerbatim(result, k, descriptor)
  }
  return result as Partial<T>
}

const PATH_RE = /[^.[\]]+/g

const parsePath = (path: string | string[]): string[] => {
  if (Array.isArray(path)) return path
  const parts = path.match(PATH_RE)
  return parts ?? []
}

const isUnsafeKey = (key: string): boolean =>
  key === '__proto__' || key === 'prototype' || key === 'constructor'

export const get = (obj: any, path: string | string[], defaultValue?: any): any => {
  const keys = parsePath(path)
  let result = obj
  for (const key of keys) {
    if (result == null || isUnsafeKey(key)) return defaultValue
    result = result[key]
  }
  return result === undefined ? defaultValue : result
}

export const set = (
  obj: Record<string, any>,
  path: string | string[],
  value: any,
): Record<string, any> => {
  const keys = parsePath(path)
  let current = obj
  for (let i = 0; i < keys.length - 1; i++) {
    const key = keys[i] as string
    if (isUnsafeKey(key)) return obj
    const nextKey = keys[i + 1] as string
    if (isUnsafeKey(nextKey)) return obj
    if (current[key] == null) {
      current[key] = /^\d+$/.test(nextKey) ? [] : {}
    }
    current = current[key]
  }
  const lastKey = keys[keys.length - 1]
  if (lastKey != null && !isUnsafeKey(lastKey)) {
    current[lastKey] = value
  }
  return obj
}

export const throttle = <T extends (...args: any[]) => any>(
  fn: T,
  wait: number = 0,
  options?: { leading?: boolean; trailing?: boolean },
): T & { cancel: () => void } => {
  const leading = options?.leading !== false
  const trailing = options?.trailing !== false
  let lastCallTime: number | undefined
  let timeoutId: ReturnType<typeof setTimeout> | undefined
  let lastArgs: any[] | undefined

  const invoke = (args: any[]) => {
    lastCallTime = Date.now()
    fn(...args)
  }

  const startTrailingTimer = (args: any[], delay: number) => {
    lastArgs = args
    if (timeoutId !== undefined) return
    timeoutId = setTimeout(() => {
      timeoutId = undefined
      // `lastArgs` is always set by `startTrailingTimer` immediately before
      // scheduling this timer, and `cancel()` clears the timer alongside
      // `lastArgs` — so the falsy branch is a defensive guard that the normal
      // schedule/fire/cancel flow never reaches.
      /* v8 ignore else */
      if (lastArgs) {
        invoke(lastArgs)
        lastArgs = undefined
      }
    }, delay)
  }

  const throttled = (...args: any[]) => {
    const now = Date.now()
    const elapsed = lastCallTime === undefined ? wait : now - lastCallTime
    if (elapsed >= wait) {
      if (leading) {
        invoke(args)
      } else {
        lastCallTime = now
        if (trailing) startTrailingTimer(args, wait)
      }
    } else if (trailing) {
      startTrailingTimer(args, wait - elapsed)
    }
  }

  throttled.cancel = () => {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId)
      timeoutId = undefined
    }
    lastArgs = undefined
    lastCallTime = undefined
  }

  return throttled as T & { cancel: () => void }
}

/**
 * Deep-merge `sources` into `target`, left to right. Plain objects merge key by
 * key; everything else (an array, a class instance, JSX) is replaced.
 */
export const merge = <T extends Record<string, any>>(
  target: T,
  ...sources: Record<string, any>[]
): T => {
  for (const source of sources) {
    if (source == null) continue
    for (const key of Object.keys(source)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
      const targetVal = (target as Record<string, unknown>)[key]
      const sourceVal = source[key]
      if (_isPlainRecord(targetVal) && _isPlainRecord(sourceVal)) {
        ;(target as Record<string, unknown>)[key] = merge({ ...targetVal }, sourceVal)
      } else {
        ;(target as Record<string, unknown>)[key] = sourceVal
      }
    }
  }
  return target
}
