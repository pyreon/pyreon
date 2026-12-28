import type { AnyLoaderContext, RouteRecord } from './types'

/**
 * Call a record's client loader. In development `globalThis.__PYREON_LOADER_RUNNING__`
 * is true until it returns (its first `await`), so that code which knows better
 * can say so: `@pyreon/zero` warns when a loader reads the locale of the page
 * on screen instead of `ctx.path`.
 */
export function callLoader(record: RouteRecord, ctx: AnyLoaderContext): Promise<unknown> {
  if (process.env.NODE_ENV === 'production') return record.loader!(ctx)
  const flag = globalThis as { __PYREON_LOADER_RUNNING__?: boolean }
  const outer = flag.__PYREON_LOADER_RUNNING__ === true
  flag.__PYREON_LOADER_RUNNING__ = true
  try {
    return record.loader!(ctx)
  } finally {
    flag.__PYREON_LOADER_RUNNING__ = outer
  }
}
