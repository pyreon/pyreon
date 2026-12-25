/**
 * The platform wrapper every EDGE deploy (Vercel Edge, Netlify Edge, Deno)
 * puts in front of the edge server bundle.
 *
 * Two files, because ES modules evaluate their imports in order, depth-first:
 * `init` runs to completion before the server bundle's module body — so the
 * globals it sets are in place when `createServer → readBuiltTemplate` runs
 * at module-eval, with no top-level `await` and no dynamic `import()` (both
 * of which some edge runtimes restrict).
 *
 *  - `globalThis.AsyncLocalStorage` — the edge bundle's `node:async_hooks`
 *    stub bridges to it (see `edgeNodeBuiltinsPlugin`). It is the ONE Node
 *    API imported here, and every supported edge runtime provides it.
 *  - `globalThis.__PYREON_SSR_TEMPLATE__` — edge runtimes have no
 *    filesystem, so the built template (hashed client entry + CSS) is
 *    inlined, exactly as the Cloudflare adapter does.
 *  - the platform-compression marker (see {@link platformCompressionLine}).
 */
export function renderEdgeInit(templateHtml: string, platform: string): string {
  return `import { AsyncLocalStorage } from "node:async_hooks"

globalThis.AsyncLocalStorage ??= AsyncLocalStorage
globalThis.__PYREON_SSR_TEMPLATE__ = ${JSON.stringify(templateHtml)}
${platformCompressionLine(platform)}
`
}

/**
 * The statement a deploy entry runs when its PLATFORM compresses responses
 * (Vercel, Netlify, Cloudflare, `Deno.serve`). `compressionMiddleware`
 * reads the marker at request time and stands down: compressing in the
 * function as well would double-encode on Cloudflare (it re-encodes a body
 * that already carries `Content-Encoding` unless told otherwise) and spend
 * function CPU on work the platform's edge does anyway. The node and bun
 * runners do not set it: nothing in front of them compresses.
 */
export function platformCompressionLine(platform: string): string {
  return `globalThis[Symbol.for("pyreon.zero.platformCompression")] = ${JSON.stringify(platform)}`
}

/** Name of the init module the wrapper imports first. */
export const EDGE_INIT_FILE = '_pyreon-edge-init.js'

/**
 * `__pyreonSendable(response)`: the response, or a throw when one of its
 * headers cannot be sent. A web `Response` accepts a control character in a
 * header value, HTTP cannot carry one. Refused here, inside the request
 * callback, it is that request's error like any other, whichever host writes
 * the response.
 */
export const SENDABLE_RESPONSE_RUNTIME = `function __pyreonSendable(response) {
  for (const [name, value] of response.headers) {
    if (!/[\\0-\\x08\\x0a-\\x1f\\x7f]/.test(value)) continue
    if (response.body) response.body.cancel().catch(() => {})
    throw new Error("[Pyreon] The response header \\"" + name + "\\" holds a control character, which HTTP cannot carry. Encode the value (encodeURIComponent) before setting the header.")
  }
  return response
}
`

/**
 * The handler body shared by every edge wrapper: forward the Web `Request`,
 * log a failure under a greppable prefix, answer 500. Needs
 * {@link SENDABLE_RESPONSE_RUNTIME} and `securityRuntime` in the module.
 */
export const EDGE_HANDLER_BODY = `  try {
    return __pyreonSendable(await handler(request))
  } catch (err) {
    console.error("[Pyreon SSR] handler failed:", err)
    return new Response("Internal Server Error", { status: 500, headers: __pyreonSecurityHeaders(new URL(request.url)) })
  }`
