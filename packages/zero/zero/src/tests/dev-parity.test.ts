/**
 * #5086 class guard: a zero plugin's dev-server hook never lacks a production
 * counterpart silently.
 *
 * A `configureServer` middleware runs only under `vite dev`. `i18nRouting()`
 * negotiated the locale there and nowhere else (production served the default
 * page to everyone), and `aiPlugin()` served `/.well-known/openapi.yaml` in dev
 * without ever emitting it. Every plugin with the hook must now declare what
 * production does instead (`dev-parity.ts`): a build hook of the same plugin,
 * a shared runtime path, or "dev-only" with the reason.
 *
 * The plugins are FOUND by scanning the sources for the hook, so a new one
 * fails here until it is added to `FACTORIES` and declares itself.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { Plugin, PluginOption } from 'vite'
import { describe, expect, it } from 'vitest'
import { aiPlugin } from '../ai'
import { devParityOf } from '../dev-parity'
import { faviconPlugin } from '../favicon'
import { hostHeadersPlugin } from '../host-headers-plugin'
import { https } from '../https'
import { iconsPlugin } from '../icons-plugin'
import { ogImagePlugin } from '../og-image'
import * as pipeline from '../pipeline'
import { staticPreviewPlugin } from '../static-preview'
import { unheardErrorsPlugin } from '../unheard-errors-plugin'
import { zeroPlugin } from '../vite-plugin'

const SRC = join(import.meta.dirname, '..')

/** One instance of the plugins each source file defines (by path under `src/`). */
const FACTORIES: Record<string, () => PluginOption> = {
  'ai.ts': () => aiPlugin({ name: 'App', description: 'An app', origin: 'https://app.test' }),
  'favicon.ts': () => faviconPlugin({ source: 'src/favicon.svg' }),
  'og-image.ts': () => ogImagePlugin({ templates: [] }),
  'icons-plugin.ts': () => iconsPlugin({ dir: 'src/icons' }),
  'https/index.ts': () => https(),
  'static-preview.ts': () => staticPreviewPlugin(),
  'host-headers-plugin.ts': () => hostHeadersPlugin({ mode: 'spa' }),
  'unheard-errors-plugin.ts': () => unheardErrorsPlugin(),
  // `zero()` brings the plugins of the two lines above along; they are counted there.
  'vite-plugin.ts': () => flatten(zeroPlugin({ mode: 'ssr', favicon: false })).filter((p) => !['pyreon-zero-host-headers', 'pyreon-zero-unheard-errors'].includes(p.name)),
}

/**
 * The `configureServer` key in code: a method, a property, a shorthand
 * (`{ configureServer }`) or a quoted / computed-literal key — never a member
 * access (`plugin.configureServer`). Comments are stripped first. A key built
 * from a non-literal expression is not seen.
 */
const HOOK = /(?<![.\w$])['"`]?configure(?:Preview)?Server['"`]?(?![\w$])/g

function stripComments(source: string): string {
  // A small scanner: strings and template literals are kept (a glob like
  // '**/*.md' is not a comment opener), line and block comments are dropped.
  let out = ''
  let i = 0
  while (i < source.length) {
    const c = source[i]!
    const next = source[i + 1]
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1
      while (j < source.length && source[j] !== c) j += source[j] === '\\' ? 2 : 1
      out += source.slice(i, j + 1)
      i = j + 1
    } else if (c === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i++
    } else if (c === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2)
      i = end === -1 ? source.length : end + 2
    } else {
      out += c
      i++
    }
  }

  return out
}

describe('the hook scan', () => {
  it.each([
    ['method', 'configureServer(server) {}'],
    ['async method', 'async configureServer(server) {}'],
    ['property', 'configureServer: (server) => {}'],
    ['shorthand', 'const p = { name, configureServer }'],
    ['quoted key', "{ 'configureServer': fn }"],
    ['computed literal key', "{ ['configureServer']: fn }"],
    ['preview-server hook', 'configurePreviewServer(server) {}'],
  ])('sees a %s', (_kind, code) => {
    expect(stripComments(code).match(HOOK)?.length).toBe(1)
  })

  it.each([
    ['a comment', '// runs in configureServer\n/* configureServer */'],
    ['a member access', 'plugin.configureServer?.(server)'],
  ])('ignores %s', (_kind, code) => {
    expect(stripComments(code).match(HOOK)).toBeNull()
  })
})

function sources(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) {
      if (name !== 'tests') out.push(...sources(full))
    } else if (/\.tsx?$/.test(name) && !name.endsWith('.d.ts')) {
      out.push(full)
    }
  }

  return out
}

function flatten(option: PluginOption): Plugin[] {
  if (!option) return []
  if (Array.isArray(option)) return option.flatMap((o) => flatten(o as PluginOption))

  return [option as Plugin]
}

const definitions = new Map<string, number>()

for (const file of sources(SRC)) {
  const count = stripComments(readFileSync(file, 'utf-8')).match(HOOK)?.length ?? 0
  if (count > 0) definitions.set(relative(SRC, file), count)
}

describe('every zero plugin with a dev-server hook declares its production counterpart', () => {
  it('the scan finds the plugins this table covers, and no others', () => {
    // A new file with a configureServer hook must be added to FACTORIES.
    expect([...definitions.keys()].sort()).toEqual(Object.keys(FACTORIES).sort())
  })

  it.each(Object.keys(FACTORIES))('%s', (file) => {
    const withHook = flatten(FACTORIES[file]!()).filter((p) => p.configureServer !== undefined || p.configurePreviewServer !== undefined)
    const hooks = withHook.reduce((n, p) => n + (p.configureServer ? 1 : 0) + (p.configurePreviewServer ? 1 : 0), 0)
    expect(hooks, 'every hook the file defines is on an instance').toBe(definitions.get(file))
    for (const plugin of withHook) {
      const parity = devParityOf(plugin)
      expect(parity, `${plugin.name}: declareDevParity(plugin, { build | runtime | devOnly })`).toBeDefined()
      if (parity && 'build' in parity) {
        expect(typeof plugin[parity.build], `${plugin.name} names ${parity.build} but has no such hook`).not.toBe('undefined')
      }
      if (parity && 'devOnly' in parity) expect(parity.devOnly.length).toBeGreaterThan(20)
      if (parity && 'runtime' in parity) {
        // A real shared path: exported by the pipeline module, called by this
        // plugin's module AND by the production server entry.
        expect(typeof (pipeline as Record<string, unknown>)[parity.runtime], `pipeline.ts exports ${parity.runtime}`).toBe('function')
        const call = new RegExp(`\\b${parity.runtime}\\(`)
        expect(stripComments(readFileSync(join(SRC, file), 'utf-8')), `${file} calls ${parity.runtime}`).toMatch(call)
        expect(stripComments(readFileSync(join(SRC, 'entry-server.ts'), 'utf-8')), `entry-server.ts calls ${parity.runtime}`).toMatch(call)
      }
    }
  })
})

describe('aiPlugin: dev serves exactly what the build emits', () => {
  it('every URL the dev middleware answers is a file generateBundle emits (openapi.yaml included)', async () => {
    const plugin = aiPlugin({ name: 'App', description: 'An app', origin: 'https://app.test' }) as Plugin
    ;(plugin.configResolved as (c: unknown) => void)({ root: '/nonexistent', command: 'build', plugins: [] })

    const emitted = new Map<string, string>()
    await (plugin.generateBundle as (this: unknown) => Promise<void>).call({
      emitFile: (f: { fileName: string; source: string }) => emitted.set(f.fileName, f.source),
    })

    let middleware: ((req: unknown, res: unknown, next: () => void) => void) | undefined
    ;(plugin.configureServer as (s: unknown) => void)({ config: { base: '/' }, middlewares: { use: (fn: typeof middleware) => (middleware = fn) } })
    const served = new Map<string, { type: string; body: string }>()
    for (const url of ['/llms.txt', '/llms-full.txt', '/.well-known/ai-plugin.json', '/.well-known/openapi.json', '/.well-known/openapi.yaml', '/other']) {
      const headers: Record<string, string> = {}
      middleware!(
        { url },
        { setHeader: (k: string, v: string) => (headers[k] = v), end: (body: string) => served.set(url, { type: headers['Content-Type']!, body }) },
        () => {},
      )
    }

    expect([...served.keys()].map((u) => u.slice(1)).sort()).toEqual([...emitted.keys()].sort())
    for (const [url, { body }] of served) expect(body, url).toBe(emitted.get(url.slice(1)))
    expect(emitted.has('.well-known/openapi.yaml')).toBe(true)
    expect(served.get('/.well-known/openapi.yaml')!.type).toBe('application/yaml')
    // A JSON document is valid YAML 1.2: the YAML name carries the same spec.
    expect(JSON.parse(emitted.get('.well-known/openapi.yaml')!)).toHaveProperty('openapi')
  })
})
