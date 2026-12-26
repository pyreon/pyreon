/**
 * The security headers of an answer zero does not build itself: what Vite, the
 * user's plugins and its config answer in `zero dev` and `vite preview`.
 */
import type { IncomingMessage, OutgoingHttpHeader, OutgoingHttpHeaders, ServerResponse } from 'node:http'
import { requestUrlFromTarget } from './adapters/request-runtime'
import type { SecurityPlan } from './security-headers'
import { missingAt } from './security-headers'

type PassedHeaders = OutgoingHttpHeaders | readonly unknown[]

/** The headers `writeHead` was given, one entry per name: `[name, value, …]`, `[[name, value], …]` or an object. */
function passedHeaders(passed: PassedHeaders): Iterable<[string, OutgoingHttpHeader]> {
  if (!Array.isArray(passed)) return Object.entries(passed) as [string, OutgoingHttpHeader][]
  // Not in the first form: a value there can be a list itself (`set-cookie`).
  const flat = (Array.isArray(passed[0]) ? passed.flat() : passed) as OutgoingHttpHeader[]
  const byName = new Map<string, [string, OutgoingHttpHeader]>()
  for (let i = 0; i < flat.length; i += 2) {
    const name = String(flat[i])
    const value = flat[i + 1] as OutgoingHttpHeader
    const before = byName.get(name.toLowerCase())
    if (before === undefined) byName.set(name.toLowerCase(), [name, value])
    else before[1] = [before[1], value].flat().map(String)
  }

  return byName.values()
}

/** Every header `res` has now. */
function headersOf(res: ServerResponse): Headers {
  const own = new Headers()
  for (const name of res.getHeaderNames()) {
    for (const value of [res.getHeader(name)].flat()) own.append(name, String(value))
  }

  return own
}

/**
 * Add to `res` what `missing` returns for the headers the answer has itself.
 * It is asked when the answer starts: what comes after us sets its headers
 * late (`server.headers`, a plugin), and an own framing header decides framing
 * alone.
 */
export function addWhenAnswered(res: ServerResponse, missing: (own: Headers) => [string, string][]): void {
  const writeHead = res.writeHead.bind(res) as (status: number, message?: string) => ServerResponse
  const start = (status: number, first?: string | PassedHeaders, second?: PassedHeaders): ServerResponse => {
    const message = typeof first === 'string' ? first : undefined
    // A second start is Node's error to throw.
    if (!res.headersSent) {
      const passed = typeof first === 'object' ? first : second
      for (const [name, value] of passed ? passedHeaders(passed) : []) res.setHeader(name, value)
      for (const [name, value] of missing(headersOf(res))) res.setHeader(name, value)
    }

    return message === undefined ? writeHead(status) : writeHead(status, message)
  }
  res.writeHead = start as typeof res.writeHead
}

/** {@link addWhenAnswered} with the plan of the zero config, the one a host's files follow. */
export function addConfigHeaders(plan: SecurityPlan | null, req: IncomingMessage, res: ServerResponse): void {
  const url = plan === null ? null : requestUrlFromTarget(req.url, 'http://localhost')
  if (plan !== null && url !== null) addWhenAnswered(res, (own) => missingAt(plan, url, own))
}
