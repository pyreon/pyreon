import { AsyncLocalStorage } from 'node:async_hooks'
import { getContextOwner } from '@pyreon/reactivity'
import { _noteRequestRead } from '@pyreon/reactivity/internal'

/**
 * What belongs to the current request, by its async context.
 *
 * `read` is the one answer to "the current request" for code outside the
 * renderer: a package or an application that gets something of the request
 * gets it through here. It notes the read, so that a computed created at
 * module level holds one value per request. `renderer` is the renderer's own
 * bookkeeping, whose result never reaches application code;
 * `request-store.test.ts` lists who may call it.
 */
export class RequestStore<T> {
  private readonly als = new AsyncLocalStorage<T>()

  read(): T | undefined {
    const value = this.als.getStore()
    // Outside a request too: a value read at startup is not a visitor's. Under
    // a context owner this process mounts a DOM tree (a test), as a browser does.
    // So a test that mounts first and then renders on the server inside that
    // owner sees the mounted owner, not the request.
    if (value !== undefined || getContextOwner() === null) _noteRequestRead()

    return value
  }

  renderer(): T | undefined {
    return this.als.getStore()
  }

  run<A extends unknown[], R>(value: T, fn: (...args: A) => R, ...args: A): R {
    return this.als.run(value, fn, ...args)
  }

  /** Run `fn` outside every request. */
  exit<R>(fn: () => R): R {
    return this.als.exit(fn)
  }
}
