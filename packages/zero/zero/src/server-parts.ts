/** What zero adds to the parts that a server carries (`@pyreon/server`). */
import type { Middleware } from '@pyreon/server'
import type { ServerParts } from '@pyreon/server/internal'
import { _serverParts } from '@pyreon/server/internal'
import type { CreateActionMiddlewareOptions } from './actions-core'
import type { PagePurges } from './isr'
import type { PageKeeper } from './page-cache-problem'
import type { ServerIslandSignatureOptions } from './server-island-token'
import type { ZeroConfig } from './types'

/**
 * What `createServer` was given and zero's dev server runs too, in the same
 * `createRequestPipeline`: without it the entry's `middleware` (auth, a CSP of
 * its own) would run in production only.
 */
export interface PipelineParts {
  /** What the entry's own `config` says about the steps on every answer. */
  config?: Pick<ZeroConfig, 'security' | 'compression'>
  middleware?: Middleware[]
  actions?: CreateActionMiddlewareOptions | false
  serverIslands?: ServerIslandSignatureOptions
}

export interface ZeroServerParts extends ServerParts {
  /** Only a server of `createServer` has it. */
  pipeline?: PipelineParts
  /** Of what keeps pages: a server of `createServer`, and a `createISRHandler`. */
  purges?: PagePurges
}

export const zeroServerParts = (server: unknown): ZeroServerParts | undefined => _serverParts(server)

/** What `server` keeps pages with, or `undefined`: a `createHandler`, a function of the app. */
export function pageKeeper(server: unknown): PageKeeper | undefined {
  const parts = zeroServerParts(server)
  if (parts?.pipeline) return 'createServer'

  return parts?.purges ? 'createISRHandler' : undefined
}
