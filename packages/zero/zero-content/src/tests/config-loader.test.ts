/**
 * content.config.{ts,...} loader — file discovery + dynamic import +
 * shape validation.
 */
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  defaultLoader,
  emptyConfigWarning,
  findConfigFile,
  loadConfig,
  validateConfigShape,
  ConfigLoadSession,
  unknownConfigKeysWarning,
  viteRunnerLoader,
} from '../config-loader'
import { defineConfig } from '../config'

describe('findConfigFile', () => {
  let tmpDir: string

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zero-content-cfg-'))
  })

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  it('returns null when no candidate file exists', async () => {
    expect(await findConfigFile(tmpDir)).toBeNull()
  })

  it('finds content.config.ts', async () => {
    const abs = path.join(tmpDir, 'content.config.ts')
    await fs.writeFile(abs, 'export default {}')
    expect(await findConfigFile(tmpDir)).toBe(abs)
  })

  it('prefers .ts over .js when both exist', async () => {
    const tsAbs = path.join(tmpDir, 'content.config.ts')
    const jsAbs = path.join(tmpDir, 'content.config.js')
    await fs.writeFile(tsAbs, 'export default {}')
    await fs.writeFile(jsAbs, 'export default {}')
    expect(await findConfigFile(tmpDir)).toBe(tsAbs)
  })

  it('falls back to .js when .ts is missing', async () => {
    const jsAbs = path.join(tmpDir, 'content.config.js')
    await fs.writeFile(jsAbs, 'export default {}')
    expect(await findConfigFile(tmpDir)).toBe(jsAbs)
  })
})

describe('validateConfigShape', () => {
  it('accepts a valid config', () => {
    expect(() =>
      validateConfigShape(
        { collections: { docs: { type: 'pages', schema: {} } } },
        '/abs/content.config.ts',
        '/abs',
      ),
    ).not.toThrow()
  })

  it('throws when the value is not an object', () => {
    expect(() =>
      validateConfigShape(null, '/abs/content.config.ts', '/abs'),
    ).toThrow('defineConfig must return an object')
  })

  it('accepts a config without collections (components / mdxDir only)', () => {
    expect(() => validateConfigShape({}, '/abs/content.config.ts', '/abs')).not.toThrow()
  })

  it.each([
    ['null', null],
    ['a string', 'docs'],
    ['a Map', new Map()],
    ['a class instance', new (class Collections {})()],
  ])('throws the named error when collections is %s (only a missing key defaults)', (_label, collections) => {
    expect(() => validateConfigShape({ collections }, '/abs/content.config.ts', '/abs')).toThrow(
      '[@pyreon/zero-content] content.config.ts: defineConfig must include a "collections" map.',
    )
  })

  it('throws when collections is an array', () => {
    expect(() =>
      validateConfigShape(
        { collections: [] },
        '/abs/content.config.ts',
        '/abs',
      ),
    ).toThrow('"collections" map')
  })

  it('throws when a collection is null', () => {
    expect(() =>
      validateConfigShape(
        { collections: { docs: null } },
        '/abs/content.config.ts',
        '/abs',
      ),
    ).toThrow('must be a defineCollection')
  })

  it('throws when a collection is a string', () => {
    expect(() =>
      validateConfigShape(
        { collections: { docs: 'not an object' } },
        '/abs/content.config.ts',
        '/abs',
      ),
    ).toThrow('must be a defineCollection')
  })

  it('throws when a collection has invalid type', () => {
    expect(() =>
      validateConfigShape(
        { collections: { docs: { type: 'foo', schema: {} } } },
        '/abs/content.config.ts',
        '/abs',
      ),
    ).toThrow(`invalid type "foo"`)
  })

  it('throws when a collection is missing a schema', () => {
    expect(() =>
      validateConfigShape(
        { collections: { docs: { type: 'pages' } } },
        '/abs/content.config.ts',
        '/abs',
      ),
    ).toThrow('missing a schema')
  })
})

describe('loadConfig', () => {
  let tmpDir: string

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zero-content-load-'))
  })

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  it('returns null when no config exists', async () => {
    const result = await loadConfig(tmpDir, async () => ({}))
    expect(result).toBeNull()
  })

  it('loads + returns the config', async () => {
    await fs.writeFile(path.join(tmpDir, 'content.config.js'), '')
    const loader = vi.fn().mockResolvedValue({
      default: {
        collections: {
          docs: { type: 'pages', schema: { whatever: true } },
        },
      },
    })
    const result = await loadConfig(tmpDir, loader)
    expect(result).not.toBeNull()
    expect(result!.config.collections.docs!.type).toBe('pages')
  })

  it('throws when the loaded module has no default export', async () => {
    await fs.writeFile(path.join(tmpDir, 'content.config.js'), '')
    const loader = vi.fn().mockResolvedValue({})
    await expect(loadConfig(tmpDir, loader)).rejects.toThrow(
      'has no default export',
    )
  })
})

describe('defaultLoader', () => {
  // A Vite module runner, so a config resolves its imports like the app.
  it('loads a .ts config whose imports are extensionless and index files', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'zero-content-runner-'))
    try {
      await fs.mkdir(path.join(dir, 'lib', 'paths'), { recursive: true })
      await fs.writeFile(path.join(dir, 'lib', 'schema.ts'), 'export const schema: object = {}\n')
      await fs.writeFile(path.join(dir, 'lib', 'paths', 'index.ts'), "export const docs = 'src/content/docs'\n")
      await fs.writeFile(
        path.join(dir, 'content.config.ts'),
        "import { schema } from './lib/schema'\nimport { docs } from './lib/paths'\nexport default { collections: { docs: { type: 'pages', path: docs, schema } } }\n",
      )
      const loaded = await loadConfig(dir, defaultLoader)
      expect(loaded?.config.collections.docs?.path).toBe('src/content/docs')
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  }, 30_000)
})

describe('loadConfig — a failure names the file and the cause', () => {
  it('wraps the loader error in a [Pyreon] error with the cause attached', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'zero-content-fail-'))
    try {
      await fs.writeFile(path.join(dir, 'content.config.ts'), '')
      const cause = new Error('Cannot find module ./lib/schema')
      const err = await loadConfig(dir, async () => {
        throw cause
      }).catch((e: Error) => e)
      // The original error's message, then its stack frames, then the fix.
      const [frames] = (cause.stack ?? '').split('\n').slice(1, 2)
      expect((err as Error).message).toMatch(
        /^\[Pyreon\] zero-content: Failed to load content config content\.config\.ts: Cannot find module \.\/lib\/schema\n {4}at /,
      )
      expect((err as Error).message).toContain(frames!)
      expect((err as Error).message).toMatch(
        /\nFix the error above \(or the module it names\); until the config loads, every collection is empty and getCollection\(\) \/ getEntry\(\) find nothing\.$/,
      )
      expect((err as Error).cause).toBe(cause)
      const nonError = await loadConfig(dir, async () => {
        throw 'plain string'
      }).catch((e: Error) => e.message)
      expect(nonError).toContain('content.config.ts: plain string')
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })
})

describe('collection names', () => {
  const withName = (name: string) => ({ collections: { [name]: { type: 'pages', schema: {} } } })

  it.each(['docs-en', 'docs.en', 'a b', '2024', 'class', 'über', ''])('accepts %j', (name) => {
    expect(() => validateConfigShape(withName(name), '/abs/content.config.ts', '/abs')).not.toThrow()
  })

  it.each(['a/b', 'a\\b', '.', '..', 'a\nb'])('rejects %j, which would be a path', (name) => {
    expect(() => validateConfigShape(withName(name), '/abs/content.config.ts', '/abs')).toThrow(
      /\[Pyreon\] zero-content: content\.config\.ts: collection name .* cannot be used/,
    )
  })
})

describe('emptyConfigWarning', () => {
  it('warns only for a config that declares nothing', () => {
    const configFile = '/abs/content.config.ts'
    expect(emptyConfigWarning({ config: { collections: {} }, configFile }, '/abs')).toContain(
      'content.config.ts declares no collections',
    )
    expect(
      emptyConfigWarning({ config: { collections: { docs: { type: 'pages', schema: {} } } }, configFile }, '/abs'),
    ).toBeNull()
    // A config for markdown rendering only says what it is for.
    expect(emptyConfigWarning({ config: { collections: {}, components: {} as never }, configFile }, '/abs')).toBeNull()
    expect(emptyConfigWarning({ config: { collections: {}, mdxDir: 'src/widgets' }, configFile }, '/abs')).toBeNull()
  })
})

describe('unknownConfigKeysWarning', () => {
  const configFile = '/abs/content.config.ts'
  it('names a misspelled top-level key and the nearest valid one', () => {
    const config = { collections: {}, collection: { docs: {} }, mdxdir: 'src/mdx' } as never
    expect(unknownConfigKeysWarning({ config, configFile }, '/abs')).toBe(
      '[Pyreon] zero-content: content.config.ts has unknown top-level keys "collection" (did you mean "collections"?), "mdxdir" (did you mean "mdxDir"?). defineConfig reads only collections, components, mdxDir; any other key is ignored.',
    )
  })

  it('is null for a config with only known keys', () => {
    expect(unknownConfigKeysWarning({ config: { collections: {}, mdxDir: 'x' }, configFile }, '/abs')).toBeNull()
  })
})

describe('a config without collections', () => {
  it('loads with collections: {} (a markdown-components-only site)', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'zero-content-nocoll-'))
    try {
      await fs.writeFile(path.join(dir, 'content.config.js'), '')
      const loaded = await loadConfig(dir, async () => ({ default: { mdxDir: 'src/widgets' } }))
      expect(loaded?.config.collections).toEqual({})
      expect(loaded?.config.mdxDir).toBe('src/widgets')
      expect(defineConfig({ mdxDir: 'src/widgets' }).collections).toEqual({})
      const withCollections = { collections: { docs: { type: 'pages' as const, schema: {} } } }
      expect(defineConfig(withCollections)).toBe(withCollections)
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })
})

/** One `ConfigLoadSession` per config directory, as one plugin instance has. */
const sessions = new Map<string, ConfigLoadSession>()

async function sessionLoad(dir: string) {
  let session = sessions.get(dir)
  if (!session) sessions.set(dir, (session = new ConfigLoadSession()))
  const result = await session.run((tracker) => loadConfig(dir, viteRunnerLoader(dir, {}, tracker)))

  return result === null ? undefined : result.value
}

describe('viteRunnerLoader — CommonJS files a config imports', () => {
  const workspaceTmp = async (prefix: string) => {
    // Inside the workspace: vitest's own import() refuses a file under the OS
    // tmpdir (a real Node process does not).
    await fs.mkdir(path.join(process.cwd(), 'src', 'tests', '__tmp__'), { recursive: true })
    return fs.mkdtemp(path.join(process.cwd(), 'src', 'tests', '__tmp__', prefix))
  }

  it('loads a .cjs import through require(), running every module once', async () => {
    const dir = await workspaceTmp('zero-content-cjs-')
    const g = globalThis as { __zcSideCount?: number; __zcCjsCount?: number }
    delete g.__zcSideCount
    delete g.__zcCjsCount
    try {
      await fs.writeFile(path.join(dir, 'side.mjs'), 'globalThis.__zcSideCount = (globalThis.__zcSideCount ?? 0) + 1\n')
      await fs.writeFile(
        path.join(dir, 'helper.cjs'),
        "globalThis.__zcCjsCount = (globalThis.__zcCjsCount ?? 0) + 1\nmodule.exports = { dir: 'from-cjs', class: 'reserved key' }\n",
      )
      await fs.writeFile(
        path.join(dir, 'content.config.mjs'),
        "import './side.mjs'\nimport helper, { dir } from './helper.cjs'\nexport default { collections: {}, mdxDir: dir, components: undefined, x: helper.class }\n",
      )
      const loaded = await sessionLoad(dir)
      expect(loaded?.config.mdxDir).toBe('from-cjs')
      expect((loaded!.config as unknown as { x: string }).x).toBe('reserved key')
      expect(g.__zcSideCount).toBe(1)
      expect(g.__zcCjsCount).toBe(1)
      // A second load (dev reload) sees the file as it is now.
      await fs.writeFile(path.join(dir, 'helper.cjs'), "module.exports = { dir: 'edited', class: 'k' }\n")
      expect((await sessionLoad(dir))?.config.mdxDir).toBe('edited')
    } finally {
      delete g.__zcSideCount
      delete g.__zcCjsCount
      await fs.rm(dir, { recursive: true, force: true })
    }
  }, 30_000)

  it.each([
    ['a.cjs first', "import a from './a.cjs'\nimport b from './b.cjs'"],
    ['b.cjs first', "import b from './b.cjs'\nimport a from './a.cjs'"],
  ])('a .cjs file that another .cjs file require()s runs once, as one object (%s)', async (_label, imports) => {
    const dir = await workspaceTmp('zero-content-cjsab-')
    const g = globalThis as { __zcB?: number }
    delete g.__zcB
    try {
      await fs.writeFile(path.join(dir, 'b.cjs'), 'globalThis.__zcB = (globalThis.__zcB ?? 0) + 1\nmodule.exports = { tag: "b" }\n')
      await fs.writeFile(path.join(dir, 'a.cjs'), "module.exports = { b: require('./b.cjs') }\n")
      await fs.writeFile(
        path.join(dir, 'content.config.mjs'),
        `${imports}\nexport default { collections: {}, mdxDir: String(a.b === b) }\n`,
      )
      const loaded = await sessionLoad(dir)
      expect(loaded?.config.mdxDir).toBe('true')
      expect(g.__zcB).toBe(1)
    } finally {
      delete g.__zcB
      await fs.rm(dir, { recursive: true, force: true })
    }
  }, 30_000)

  it('a reload sees an edit to a file reached only through require()', async () => {
    const dir = await workspaceTmp('zero-content-cjsreq-')
    try {
      await fs.writeFile(path.join(dir, 'inner.cjs'), "module.exports = 'v1'\n")
      await fs.writeFile(path.join(dir, 'outer.cjs'), "module.exports = { v: require('./inner.cjs') }\n")
      await fs.writeFile(path.join(dir, 'content.config.mjs'), "import { v } from './outer.cjs'\nexport default { collections: {}, mdxDir: v }\n")
      expect((await sessionLoad(dir))?.config.mdxDir).toBe('v1')
      await fs.writeFile(path.join(dir, 'inner.cjs'), "module.exports = 'v2'\n")
      expect((await sessionLoad(dir))?.config.mdxDir).toBe('v2')
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  }, 30_000)

  it('exports keys that match the shim\'s own binding names', async () => {
    const dir = await workspaceTmp('zero-content-cjskeys-')
    try {
      await fs.writeFile(path.join(dir, 'h.cjs'), "module.exports = { a: 1, __cjs: 2, createRequire: 3, __cjs_: 4 }\n")
      await fs.writeFile(
        path.join(dir, 'content.config.mjs'),
        "import { a, __cjs, createRequire, __cjs_ } from './h.cjs'\nexport default { collections: {}, mdxDir: [a, __cjs, createRequire, __cjs_].join(',') }\n",
      )
      expect((await sessionLoad(dir))?.config.mdxDir).toBe('1,2,3,4')
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  }, 30_000)

  it('never suggests renaming to .cjs when the failing frame already is a .cjs file', async () => {
    const dir = await workspaceTmp('zero-content-cjshint-')
    try {
      await fs.writeFile(path.join(dir, 'content.config.mjs'), 'export default { collections: {} }\n')
      const fromCjs = new Error('module is not defined')
      fromCjs.stack = `ReferenceError: module is not defined\n    at ${path.join(dir, 'h.cjs')}:1:1\n    at async load (x.js:2:2)`
      const message = await loadConfig(dir, async () => { throw fromCjs }).catch((e: Error) => e.message)
      expect(message).not.toContain('rename it to .cjs')
      expect(message).toContain('A .cjs file was evaluated as an ES module')
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })

  it('two sessions (two plugin instances) loading at once each refresh their own .cjs files', async () => {
    const dirs = [await workspaceTmp('zero-content-sessA-'), await workspaceTmp('zero-content-sessB-')]
    try {
      for (const d of dirs) {
        await fs.writeFile(path.join(d, 'inner.cjs'), "module.exports = 'v1'\n")
        await fs.writeFile(path.join(d, 'outer.cjs'), "module.exports = { v: require('./inner.cjs') }\n")
        await fs.writeFile(path.join(d, 'content.config.mjs'), "import { v } from './outer.cjs'\nexport default { collections: {}, mdxDir: v }\n")
      }
      const [a, b] = dirs.map(() => new ConfigLoadSession())
      const deps: string[][] = [[], []]
      const load = (i: number) =>
        [a, b][i]!.run((t) => loadConfig(dirs[i]!, viteRunnerLoader(dirs[i]!, {}, t)), (files) => { deps[i] = files })
      const first = await Promise.all([load(0), load(1)])
      expect(first.map((r) => r?.value?.config.mdxDir)).toEqual(['v1', 'v1'])
      // Each session claims only its own files.
      for (const i of [0, 1]) {
        expect(deps[i]!.every((f) => f.startsWith(dirs[i]!)), deps[i]!.join()).toBe(true)
        expect(deps[i]).toContain(path.join(dirs[i]!, 'inner.cjs'))
      }
      for (const d of dirs) await fs.writeFile(path.join(d, 'inner.cjs'), "module.exports = 'v2'\n")
      const second = await Promise.all([load(0), load(1)])
      expect(second.map((r) => r?.value?.config.mdxDir)).toEqual(['v2', 'v2'])
    } finally {
      for (const d of dirs) await fs.rm(d, { recursive: true, force: true })
    }
  }, 30_000)

  it('a load requested while another is in flight supersedes it; loads never overlap', async () => {
    const session = new ConfigLoadSession()
    const order: string[] = []
    const slow = (name: string, ms: number) => async () => {
      order.push(`start ${name}`)
      await new Promise((r) => setTimeout(r, ms))
      order.push(`end ${name}`)

      return name
    }
    const deps: string[][] = []
    const first = session.run(slow('first', 30), () => deps.push(['first']))
    await new Promise((r) => setTimeout(r, 5)) // the first is in flight now
    const results = await Promise.all([
      first,
      session.run(slow('second', 1), () => deps.push(['second'])),
      session.run(slow('third', 1), () => deps.push(['third'])),
    ])
    // The first was in flight: it ran to completion but is not adopted; the
    // second was superseded before it started and never ran.
    expect(results).toEqual([null, null, { value: 'third' }])
    expect(order).toEqual(['start first', 'end first', 'start third', 'end third'])
    expect(deps).toEqual([['third']])
  })

  it('a superseded load that FAILS resolves null instead of throwing (a broken save, then the fix)', async () => {
    const session = new ConfigLoadSession()
    const broken = session.run(async () => {
      await new Promise((r) => setTimeout(r, 30))
      throw new Error('the broken save')
    })
    await new Promise((r) => setTimeout(r, 5)) // the broken load is in flight now
    const fixed = session.run(async () => 'the fix')
    await expect(broken).resolves.toBeNull()
    await expect(fixed).resolves.toEqual({ value: 'the fix' })
    // The current load still throws.
    await expect(session.run(async () => { throw new Error('current') })).rejects.toThrow('current')
  })

  it('a new session (a dev-server restart) sees an edit to a .cjs file an earlier session already required', async () => {
    const dir = await workspaceTmp('zero-content-restart-')
    try {
      await fs.writeFile(path.join(dir, 'inner.cjs'), "module.exports = 'v1'\n")
      await fs.writeFile(path.join(dir, 'h.cjs'), "module.exports = { v: require('./inner.cjs') }\n")
      await fs.writeFile(path.join(dir, 'content.config.mjs'), "import { v } from './h.cjs'\nexport default { collections: {}, mdxDir: v }\n")
      const load = (session: ConfigLoadSession) =>
        session.run((t) => loadConfig(dir, viteRunnerLoader(dir, {}, t))).then((r) => r?.value?.config.mdxDir)
      const before = new ConfigLoadSession()
      expect(await load(before)).toBe('v1')
      // The restarted instance: the entries the first one left are in Node's
      // require cache.
      const after = new ConfigLoadSession()
      expect(await load(after)).toBe('v1')
      await fs.writeFile(path.join(dir, 'h.cjs'), "module.exports = { v: require('./inner.cjs') + '+h2' }\n")
      expect(await load(after)).toBe('v1+h2')
      // A file reached only through require(): refreshed too.
      await fs.writeFile(path.join(dir, 'inner.cjs'), "module.exports = 'v2'\n")
      expect(await load(after)).toBe('v2+h2')
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  }, 30_000)

  it('a failed load still reports the files it read', async () => {
    const dir = await workspaceTmp('zero-content-faildeps-')
    try {
      await fs.writeFile(path.join(dir, 'helper.mjs'), "throw new Error('helper is broken')\n")
      await fs.writeFile(path.join(dir, 'content.config.mjs'), "import './helper.mjs'\nexport default { collections: {} }\n")
      let deps: string[] = []
      const session = new ConfigLoadSession()
      await expect(session.run((t) => loadConfig(dir, viteRunnerLoader(dir, {}, t)), (files) => { deps = files })).rejects.toThrow('helper is broken')
      expect(deps).toContain(path.join(dir, 'helper.mjs'))
      expect(deps).toContain(path.join(dir, 'content.config.mjs'))
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  }, 30_000)

  it('names CommonJS in a .js file as the cause, with the original stack', async () => {
    const dir = await workspaceTmp('zero-content-cjsjs-')
    try {
      await fs.writeFile(path.join(dir, 'helper.js'), "module.exports = { dir: 'x' }\n")
      await fs.writeFile(path.join(dir, 'content.config.mjs'), "import './helper.js'\nexport default { collections: {} }\n")
      const err = await sessionLoad(dir).catch((e: Error) => e)
      expect((err as Error).message).toMatch(/Failed to load content config content\.config\.mjs: module is not defined/)
      expect((err as Error).message).toContain('\n    at ')
      expect((err as Error).message).toContain('looks like CommonJS: rename it to .cjs')
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  }, 30_000)

  it('reports the runner error for a config that cannot load', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'zero-content-bothfail-'))
    try {
      await fs.writeFile(path.join(dir, 'content.config.ts'), "import { x } from './lib/nope'\nexport default { collections: x }\n")
      const err = await sessionLoad(dir).catch((e: Error) => e)
      expect((err as Error).message).toMatch(/Failed to load content config content\.config\.ts: .*lib\/nope/)
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  }, 30_000)
})
