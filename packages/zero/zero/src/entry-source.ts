/**
 * The app's server entry: which file it is, and what it passes to
 * `createServer`, read from its source, so the build can say what the server
 * will say when it starts (`config-code.ts`). The source is not evaluated:
 * what it does not spell out is `unknown`.
 *
 * @internal
 */
import { existsSync, readFileSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseSync } from 'oxc-parser'
import {
  type ConfigCode,
  configCode,
  CREATE_SERVER_ONLY,
  type EntryCode,
  GENERATED_ENTRY,
  judgeConfigCode,
  type MiddlewareKind,
  reportConfigCode,
  strongest,
  warnMiddlewareElsewhere,
} from './config-code'
import type { ZeroConfig } from './types'

const ENTRY_NAMES = ['entry-server.ts', 'entry-server.tsx', 'entry-server.js']

/**
 * The app's own server entry, relative to `root`, for `zero dev` and the build
 * alike. `undefined`: zero generates it. Two of them are an error, because only
 * one can be the server.
 */
export function findServerEntry(root: string): string | undefined {
  const found = ENTRY_NAMES.map((name) => `src/${name}`).filter((file) => existsSync(join(root, file)))
  if (found.length > 1) {
    throw new Error(`[Pyreon] This app has ${found.length} server entries: ${found.join(' and ')}. Only one can be the server: keep one and remove the other.`)
  }

  return found[0]
}

interface AstNode {
  type: string
  [key: string]: unknown
}

/** zero's own factories, as their brands say it (`shared-cache-gate.ts`). A name counts only when it is imported from zero. */
const KIND_OF_FACTORY: Record<string, 'harmless' | 'headers'> = {
  securityHeaders: 'headers',
  varyEncoding: 'harmless',
  loggerMiddleware: 'harmless',
  corsMiddleware: 'harmless',
  compressionMiddleware: 'harmless',
}

/** The kinds of the zero factories the module imports, by local name. */
function importedKinds(body: readonly AstNode[]): Map<string, 'harmless' | 'headers'> {
  const kinds = new Map<string, 'harmless' | 'headers'>()
  for (const node of body) {
    if (node.type !== 'ImportDeclaration' || !/^@pyreon\/zero(?:\/|$)/.test((node.source as { value: string }).value)) continue
    for (const { imported, local } of node.specifiers as { imported?: { name?: string }; local: { name: string } }[]) {
      const kind = KIND_OF_FACTORY[imported?.name ?? '']
      if (kind) kinds.set(local.name, kind)
    }
  }

  return kinds
}

/** Every `createServer(…)` in the module. */
function serverCalls(node: unknown): AstNode[] {
  if (Array.isArray(node)) return node.flatMap(serverCalls)
  if (!node || typeof node !== 'object') return []
  const { type, callee } = node as AstNode & { callee?: AstNode & { name?: string } }
  const inside = Object.values(node).flatMap(serverCalls)

  return type === 'CallExpression' && callee?.type === 'Identifier' && callee.name === 'createServer' ? [node as AstNode, ...inside] : inside
}

/** The properties an object literal spells out, or `undefined` when it is not one. `open`: a spread or a computed key may add more. */
function literal(node: unknown): { props: Map<string, AstNode>; open: boolean } | undefined {
  const object = node as (AstNode & { properties?: AstNode[] }) | undefined
  if (object?.type !== 'ObjectExpression') return undefined
  const props = new Map<string, AstNode>()
  let open = false
  for (const property of object.properties ?? []) {
    const key = property.key as (AstNode & { name?: string; value?: unknown }) | undefined
    const name = key?.type === 'Identifier' ? key.name : key?.type === 'Literal' ? String(key.value) : undefined
    if (property.type !== 'Property' || property.computed === true || name === undefined) open = true
    else props.set(name, property.value as AstNode)
  }

  return { props, open }
}

/** Anything but a call of one of those factories may decide about a request. */
function kindOf(node: AstNode | undefined, open: boolean, factories: ReturnType<typeof importedKinds>): MiddlewareKind {
  if (!node) return open ? 'unknown' : 'none'
  if (node.type !== 'ArrayExpression') return 'decides'
  const elements = node.elements as ((AstNode & { callee?: { name?: string } }) | null)[]

  return strongest(elements.map((element) => (element?.type === 'CallExpression' && factories.get(element.callee?.name ?? '')) || 'decides'))
}

/** The names in an options object; `unknown` when it is not spelled out. */
function namesIn(node: AstNode | undefined): readonly string[] | 'unknown' {
  const object = literal(node)

  return object && !object.open ? [...object.props.keys()] : 'unknown'
}

/** `file` names the language: `.ts`, `.tsx` or `.js`. */
export function readEntrySource(source: string, file = 'src/entry-server.ts'): EntryCode {
  const { program, errors } = parseSync(file, source, { sourceType: 'module' })
  const [server, second] = errors.length > 0 ? [] : serverCalls(program.body)
  const options = server && !second ? literal((server.arguments as AstNode[])[0]) : undefined
  if (!options) return { middleware: 'unknown', configMiddleware: 'unknown', isr: 'unknown' }

  const configNode = options.props.get('config')
  const config = configNode ? literal(configNode) : { props: new Map<string, AstNode>(), open: options.open }
  const isr = config?.props.get('isr')
  const factories = importedKinds(program.body as unknown as AstNode[])

  return {
    middleware: kindOf(options.props.get('middleware'), options.open, factories),
    configMiddleware: config ? kindOf(config.props.get('middleware'), config.open, factories) : 'unknown',
    isr: isr ? namesIn(isr) : !config || config.open ? 'unknown' : [],
  }
}

/**
 * The build's check of the functions in `zero({ … })` against the server entry
 * `file` in `root` (`undefined`: the generated one). `cached`: `createServer` has
 * an ISR cache in this app. Throws when the entry certainly lacks a rule; what
 * the source does not say is left to the server's start. Returns the names for
 * `__ZERO_CONFIG_CODE__`.
 */
export function checkEntry(config: ZeroConfig, root: string, file: string | undefined, cached: boolean): ConfigCode | undefined {
  const code = configCode(config)
  if (!code) return undefined
  const entry = file === undefined ? GENERATED_ENTRY : readEntrySource(readFileSync(join(root, file), 'utf-8'), file)
  const verdict = judgeConfigCode(code, cached ? entry : { ...entry, isr: 'unknown' })
  reportConfigCode(verdict, file === undefined ? 'new file' : 'createServer', file)
  if (verdict.elsewhere) warnMiddlewareElsewhere(file)

  return { ...code, ...(file === undefined ? {} : { entry: file }) }
}

/** An entry with a handler of its own compares nothing when it starts, so say it now. */
export async function warnWithoutCreateServer(code: ConfigCode, serverDir: string): Promise<void> {
  if (!code.options.includes('middleware')) return
  for (const file of await readdir(serverDir, { recursive: true })) {
    if (/\.m?js$/.test(file) && (await readFile(join(serverDir, file), 'utf-8')).includes(CREATE_SERVER_ONLY)) return
  }
  // oxlint-disable-next-line no-console
  console.warn(
    `[Pyreon] zero({ middleware }) in vite.config.ts does not reach the server, and ${code.entry} does not use createServer from ` +
      '@pyreon/zero/server, so zero cannot tell whether your handler runs it. Check that it does, then remove it from zero({ … }).',
  )
}

/**
 * The builds that end without the SSR post-step: static files, which no server
 * stands in front of, and `vite build --ssr <entry>`, whose `createServer`
 * compares when it starts.
 */
export function checkOtherBuild(config: ZeroConfig, build: { build: { ssr?: unknown }; define?: Record<string, unknown> }): void {
  const code = configCode(config)
  if (!code) return
  if (build.build.ssr) {
    if (build.define) build.define.__ZERO_CONFIG_CODE__ = JSON.stringify(code)
  } else if ((config.mode === 'ssg' || config.mode === 'spa') && code.options.includes('middleware')) {
    // oxlint-disable-next-line no-console
    console.warn(
      `[Pyreon] zero({ middleware }) does not run: \`mode: '${config.mode}'\` writes static files, and they are served without middleware. ` +
        "For a rule that every request has to pass, use `mode: 'ssr'` or `'isr'` and pass the middleware to createServer in src/entry-server.ts, " +
        'or set the rule where the files are hosted. Then remove it from zero({ … }).',
    )
  }
}
