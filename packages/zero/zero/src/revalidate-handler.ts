import { _logFailure } from '@pyreon/core/internal'
import type { ApiContext } from './api-routes'
import { _onDemandLookupOf } from './on-demand-lookup'
import { readRevalidateSecret, REVALIDATE_SECRET, renamedSecretHint } from './revalidate-secret'

/**
 * What `onRevalidate` returns, so that the handler can answer with what
 * happened:
 *
 * - the result of `server.revalidateNow(path)` or `server.revalidateTag(tag)`,
 * - the `Response` of a request to a host, for example a deploy hook,
 * - or `true` / `false` for anything else.
 */
export type RevalidateOutcome = boolean | { ok: boolean } | { dropped: boolean | number; problem?: string }

export interface RevalidateHandlerOptions {
  /**
   * Makes the page at `path` fresh. Zero calls it after every check passed. An
   * error it throws answers 500; the text goes to the server log only.
   *
   * `page.prerendered`: the page is a file of the deployment. The server never
   * keeps it, so only a new deployment changes it.
   */
  onRevalidate: (
    path: string,
    page: { prerendered: boolean },
  ) => RevalidateOutcome | Promise<RevalidateOutcome>

  /** The environment variable with the secret. Default: `PYREON_REVALIDATE_SECRET`. */
  secretEnvVar?: string
}

const json = (status: number, body: { accepted: boolean; path?: string; reason?: string }): Response =>
  Response.json(body, { status })

/**
 * Compare two secrets in constant time. The digests have one length, so
 * neither the first wrong byte nor the length of the secret can be measured.
 * Web Crypto, because an API route can run on an edge runtime.
 */
async function secretsMatch(given: string, expected: string): Promise<boolean> {
  const digest = async (value: string): Promise<Uint8Array> =>
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))
  const [a, b] = await Promise.all([digest(given), digest(expected)])
  let difference = 0
  for (let i = 0; i < a.length; i++) difference |= a[i]! ^ b[i]!

  return difference === 0
}

/** The secret, or the answer to a request that does not carry it the one accepted way. */
function readSecret(req: Request, url: URL, onQuerySecret: (alsoInHeader: boolean) => void): string | Response {
  // ONLY from `Authorization: Bearer <secret>`. A `?secret=` query param is
  // refused even when correct: a URL secret ends up in access and proxy logs.
  const secret = /^Bearer\s+(\S.*)$/i.exec(req.headers.get('authorization') ?? '')?.[1]?.trim()
  const inQuery = url.searchParams.has('secret')
  if (inQuery) onQuerySecret(secret !== undefined)
  if (secret) return secret

  return new Response(
    inQuery
      ? 'Bad Request: the secret must be sent as `Authorization: Bearer <secret>`; the `?secret=` query parameter is not accepted (it leaks into logs)'
      : 'Bad Request: missing `Authorization: Bearer` secret',
    { status: 400 },
  )
}

/** Whether the page will be fresh, by what `onRevalidate` returned. */
function wasAccepted(outcome: RevalidateOutcome, prerendered: boolean): boolean {
  if (typeof outcome === 'boolean') return outcome
  if (typeof outcome === 'object' && outcome !== null) {
    if ('ok' in outcome) return outcome.ok === true
    // Nothing dropped is fine for a page the server does not keep: its next
    // visitor gets a new render. A file stays the file it is, and a page with a
    // `problem` stays in the store.
    if ('dropped' in outcome) return !prerendered && outcome.problem === undefined
  }
  throw new Error(
    '[Pyreon] revalidateHandler: `onRevalidate` must return what happened: the result of `server.revalidateNow(path)`, a `Response`, or `true` / `false`.',
  )
}

/**
 * An endpoint for a webhook: "this page has changed". Export it as `POST` from
 * an API route. `vercelAdapter().revalidate(path)` calls it at
 * `/api/_pyreon-revalidate`.
 *
 * It checks the secret and the path, calls `onRevalidate`, and answers
 * `{ accepted: true }` only when the page will be fresh for the next visitor. A
 * path passes when its page exports `revalidate` (and not `0`). Everything
 * else answers 404.
 *
 * @example
 * // src/routes/api/_pyreon-revalidate.ts
 * import { revalidateHandler } from '@pyreon/zero/server'
 * import { server } from '../../entry-server'
 *
 * export const POST = revalidateHandler({ onRevalidate: (path) => server.revalidateNow(path) })
 */
export function revalidateHandler(options: RevalidateHandlerOptions): (ctx: ApiContext) => Promise<Response> {
  // A JavaScript app has no types that ask for it.
  if (typeof (options as Partial<RevalidateHandlerOptions> | undefined)?.onRevalidate !== 'function') {
    throw new Error(
      '[Pyreon] revalidateHandler needs `onRevalidate`: zero cannot know how your pages are kept. For the pages your server keeps write `revalidateHandler({ onRevalidate: (path) => server.revalidateNow(path) })`, with `server` exported from src/entry-server.ts.',
    )
  }
  const secretEnvVar = options.secretEnvVar ?? REVALIDATE_SECRET
  // Once per handler: a webhook repeats on every content change, and one line
  // is enough to find the cause without flooding the log.
  let reportedQuerySecret = false
  const reportQuerySecret = (alsoInHeader: boolean): void => {
    if (reportedQuerySecret) return
    reportedQuerySecret = true
    // Webhook senders usually discard the response body, so say it where the
    // operator looks. Never log the secret or the URL that holds it.
    console.error(
      `[Pyreon] revalidateHandler: a request sent the secret as a \`?secret=\` query parameter${
        alsoInHeader ? ' (alongside the header, which was used)' : ', which is rejected with 400, so that content is NOT being revalidated'
      }. Configure the webhook to send \`Authorization: Bearer <secret>\` and drop \`?secret=\`, then rotate ${secretEnvVar}: the secret has been written to access and proxy logs. (Reported once per handler.)`,
    )
  }

  let reportedNoSecret = false
  const reportNoSecret = (): void => {
    if (reportedNoSecret) return
    reportedNoSecret = true
    console.error(
      `[Pyreon] revalidateHandler: the environment variable ${secretEnvVar} is not set, so every call is refused.${renamedSecretHint(secretEnvVar)} (Reported once per handler.)`,
    )
  }

  return async function handler(ctx) {
    const req = ctx.request
    if (req.method !== 'POST') return new Response(`Method ${req.method} not allowed`, { status: 405 })

    const url = new URL(req.url)
    const path = url.searchParams.get('path')
    const secret = readSecret(req, url, reportQuerySecret)
    if (typeof secret !== 'string') return secret
    if (!path) return new Response('Bad Request: missing `path`', { status: 400 })

    const expected = readRevalidateSecret(secretEnvVar)
    // Fails closed: without a configured secret nobody gets further.
    if (!expected) {
      reportNoSecret()

      return new Response(`Server misconfigured: ${secretEnvVar} env var not set`, { status: 500 })
    }
    if (!(await secretsMatch(secret, expected))) return new Response('Forbidden: invalid secret', { status: 403 })

    const lookup = _onDemandLookupOf(ctx)
    if (!lookup) {
      console.error(
        '[Pyreon] revalidateHandler was called without the context of an API route, so it cannot know the pages. Export it as `POST` from a file in src/routes/api/. A wrapper passes the context on: `(ctx) => handler({ ...ctx, request })`.',
      )

      return new Response('Server misconfigured', { status: 500 })
    }
    const page = lookup(path)
    if ('refused' in page) {
      if (process.env.NODE_ENV !== 'production') {
        console.warn(`[Pyreon] revalidateHandler refused ${JSON.stringify(path)}: ${page.refused}.`)
      }

      // One answer for every refusal: it does not say which routes exist.
      return new Response('Not found', { status: 404 })
    }

    const { pathname, prerendered } = page
    let accepted: boolean
    let purge: { problem?: string } | undefined
    try {
      const outcome = await options.onRevalidate(pathname, { prerendered })
      accepted = wasAccepted(outcome, prerendered)
      purge = typeof outcome === 'object' && 'dropped' in outcome ? outcome : undefined
    } catch (error) {
      _logFailure(`[Pyreon] revalidateHandler: \`onRevalidate\` failed for ${pathname}`, error)

      return new Response('Revalidation failed', { status: 500 })
    }
    if (accepted) return json(200, { accepted, path: pathname })
    if (purge && prerendered) {
      return json(409, {
        accepted,
        path: pathname,
        reason: 'This page is a file of the deployment. Only a new deployment changes it.',
      })
    }

    if (purge?.problem !== undefined) {
      console.error(`[Pyreon] revalidateHandler: ${pathname} is not fresh. ${purge.problem}`)
    }

    return json(502, { accepted, path: pathname })
  }
}
