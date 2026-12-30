/**
 * The security headers in generated entries: the node, bun and deno runners
 * and the platform wrappers answer some requests themselves (a static file, a
 * bad request, a crashed handler), outside the request pipeline.
 */
import { globSegments } from '../route-globs'
import { frameStrictness, LOCAL_HOST, resolveSecurity, staticSecurityHeaders } from '../security-headers'
import type { FrameHeaders, SecurityInput } from '../security-headers'

/**
 * `frameAt` (security-headers.ts) in plain JavaScript, for an app with
 * `routeRules` frames: `path` read as the globs are written, both readings of
 * `%2F`, and the glob matcher of `wildcards.ts`, whose time grows with the path
 * only.
 */
const FRAME_RULES_RUNTIME = `
function __pyreonGlob(glob, input) {
  let p = 0, i = 0, resumePattern = -1, resumeInput = 0
  while (i < input.length) {
    if (p < glob.length && glob[p] === "**") {
      resumePattern = ++p
      resumeInput = i
    } else if (p < glob.length && (glob[p] === "*" || glob[p] === input[i])) {
      p++
      i++
    } else if (resumePattern !== -1) {
      p = resumePattern
      i = ++resumeInput
    } else return false
  }
  while (glob[p] === "**") p++
  return p === glob.length
}
function __pyreonFrameRule(path) {
  const paths = [path]
  if (path.endsWith(".html")) paths.push(path.slice(0, -5))
  if (path.endsWith("/index.html")) paths.push(path.slice(0, -11))
  const inputs = paths.map((p) => p.split("/").filter(Boolean))
  return __PYREON_SECURITY_RULES.find((rule) => inputs.some((input) => __pyreonGlob(rule[0], input))) ?? __PYREON_SECURITY_DEFAULT
}
function __pyreonFrameHeaders(pathname) {
  let path = pathname.replace(/\\/{2,}/g, "/").split("/").map((segment) => {
    let text = segment
    try {
      text = decodeURIComponent(segment)
    } catch {}
    return text.normalize("NFC").replaceAll("%", "%25").replaceAll("/", "%2F")
  }).join("/").replace(/\\/index\\.html$/, "") || "/"
  if (__PYREON_SECURITY_BASE !== "" && path === __PYREON_SECURITY_BASE) path = "/"
  else if (__PYREON_SECURITY_BASE !== "" && path.startsWith(__PYREON_SECURITY_BASE + "/")) path = path.slice(__PYREON_SECURITY_BASE.length)
  const rule = __pyreonFrameRule(path)
  if (!path.includes("%2F")) return rule[1]
  const split = __pyreonFrameRule(path.replaceAll("%2F", "/"))
  return split[2] > rule[2] ? split[1] : rule[1]
}
`

/**
 * Plain JavaScript: `__pyreonSecurityHeaders(url)` returns the headers of an
 * answer the entry builds itself, lower-case names; `null` for a request
 * without a valid URL. With `security: false` it returns `{}`.
 * `tests/security-static.test.ts` runs it against `addSecurityHeaders`.
 */
export function securityRuntime(input: SecurityInput): string {
  const plan = resolveSecurity(input)
  if (plan === null) return 'function __pyreonSecurityHeaders() {\n  return {}\n}\n'
  const lower = (frame: FrameHeaders): Record<string, string> => {
    const pairs = Object.entries(staticSecurityHeaders(plan, frame)).map(([name, value]) => [name.toLowerCase(), value])

    return Object.fromEntries(pairs)
  }
  const rule = (glob: string, frame: FrameHeaders): string => JSON.stringify([globSegments(glob), lower(frame), frameStrictness(frame)])
  const ruled = plan.rules.length > 0

  return `// The security headers of the answers built here (\`zero({ security })\`).
const __PYREON_SECURITY = ${JSON.stringify(lower(plan.frame))}
${
  ruled
    ? `const __PYREON_SECURITY_BASE = ${JSON.stringify(plan.readableBase)}
const __PYREON_SECURITY_DEFAULT = [[], __PYREON_SECURITY, ${frameStrictness(plan.frame)}]
const __PYREON_SECURITY_RULES = [${plan.rules.map((r) => rule(r.glob, r.frame)).join(', ')}]${FRAME_RULES_RUNTIME}`
    : ''
}function __pyreonSecurityHeaders(url) {
  if (url === null) return __PYREON_SECURITY
  const headers = ${ruled ? '__pyreonFrameHeaders(url.pathname)' : '__PYREON_SECURITY'}
  return ${plan.hsts === null ? 'headers' : `url.protocol === "https:" && !${String(LOCAL_HOST)}.test(url.hostname) ? { ...headers, "strict-transport-security": ${JSON.stringify(plan.hsts)} } : headers`}
}
`
}

/**
 * Plain JavaScript for a runner that returns `Response`s (bun, deno), after
 * {@link securityRuntime} and `REQUEST_RUNTIME`. `__pyreonSecured(answer,
 * fixedOrigin)` is `answer` whose responses all carry the headers: one place, so
 * an error answer added later has them too. The app's own answers got theirs in
 * the request pipeline and go through `__pyreonFromApp`, which leaves them
 * alone. Every other response is built for its request, so it is edited in
 * place (bun sends an unread `Bun.file` body without copying it).
 */
export const SECURED_ANSWERS_RUNTIME = `const __pyreonAppAnswers = new WeakSet()
function __pyreonFromApp(response) {
  __pyreonAppAnswers.add(response)
  return response
}
function __pyreonSecured(answer, fixedOrigin) {
  return async (request, info) => {
    const response = await answer(request, info)
    if (__pyreonAppAnswers.has(response)) return response
    let url = null
    try {
      url = new URL(request.url)
      if (fixedOrigin !== null) url = __pyreonRequestUrl(url.pathname + url.search, fixedOrigin)
    } catch {}
    for (const [name, value] of Object.entries(__pyreonSecurityHeaders(url))) response.headers.set(name, value)
    return response
  }
}
`
