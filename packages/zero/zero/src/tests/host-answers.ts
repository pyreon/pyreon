/**
 * Where a request goes on each host, asked of the files that an adapter wrote:
 * `file` is the path of the file that answers, in what the host serves, and
 * `server` a function. The routing is read as the host's documentation says it;
 * no host runs here. `e2e/edge-runtimes.spec.ts` runs the functions in their
 * real runtimes.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { NETLIFY_ADAPTER_OUTPUT, VERCEL_ADAPTER_OUTPUT } from '../adapters/contract'

export type HostAnswer = { file: string; headers?: Record<string, string> } | { server: string; headers?: Record<string, string> } | 'nothing'

export type Host = (path: string, method?: string) => HostAnswer

const isFile = (path: string): boolean => existsSync(path) && statSync(path).isFile()

interface VercelRoute {
  src: string
  dest?: string
  methods?: string[]
  headers?: Record<string, string>
  continue?: boolean
  caseSensitive?: boolean
}

/** `vercelAdapter`: the first route whose `src` and `methods` match decides, and one with `continue` only adds its headers. `src` is taken as it is written: the documentation does not say that it is for the whole path. */
export function vercelHost(projectRoot: string): Host & { patterns: string[] } {
  const out = join(projectRoot, ...VERCEL_ADAPTER_OUTPUT.outputDir.split('/'))
  const { routes } = JSON.parse(readFileSync(join(out, 'config.json'), 'utf8')) as { routes: VercelRoute[] }

  const host: Host = (path, method = 'GET') => {
    const headers: Record<string, string> = {}
    for (const route of routes) {
      const match = new RegExp(route.src, route.caseSensitive ? '' : 'i').exec(path)
      if (!match || (route.methods && !route.methods.includes(method))) continue
      Object.assign(headers, route.headers)
      if (route.continue) continue
      const to = decodeURIComponent((route.dest ?? path).replace(/\$(\d+)/g, (_, group: string) => match[Number(group)] ?? ''))
      if (existsSync(join(out, 'functions', `${to.slice(1)}.func`))) return { server: to.slice(1), headers }

      return isFile(join(out, 'static', to)) ? { file: to, headers } : 'nothing'
    }

    return 'nothing'
  }

  return Object.assign(host, { patterns: routes.map(({ src }) => src) })
}

/** `netlifyAdapter`: an edge function that matches runs first, then the publish folder answers, then the Node function. */
export function netlifyHost(outDir: string): Host & { functions: string[] } {
  const functions = join(outDir, NETLIFY_ADAPTER_OUTPUT.edgeFunctionsDir)
  const edge = readdirSync(functions).map((name) => {
    const code = readFileSync(join(functions, name, `${name}.js`), 'utf8')
    const start = 'export const config = '
    const config = JSON.parse(code.slice(code.indexOf(start) + start.length)) as { pattern: string[]; excludedPattern?: string[]; method?: string[] }

    return { name, ...config }
  })
  const isMatch = (patterns: string[] | undefined, path: string): boolean => (patterns ?? []).some((pattern) => new RegExp(pattern).test(path))

  const host: Host = (path, method = 'GET') => {
    const found = edge.find((one) => isMatch(one.pattern, path) && !isMatch(one.excludedPattern, path) && (one.method === undefined || one.method.includes(method)))
    if (found) return { server: found.name }
    const page = decodeURIComponent(path).replace(/\/$/, '')
    const file = [page, `${page}/index.html`, `${page}.html`].find((name) => isFile(join(outDir, NETLIFY_ADAPTER_OUTPUT.publishDir, name)))

    return file === undefined ? { server: NETLIFY_ADAPTER_OUTPUT.functionName } : { file }
  }

  return Object.assign(host, { functions: edge.map(({ name }) => name) })
}
