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

describe('viteRunnerLoader — a config Node loads but the Vite runner cannot', () => {
  it('falls back to Node import() and warns with the runner error', async () => {
    // Inside the workspace: vitest's own import() refuses a file under the OS
    // tmpdir (a real Node process does not).
    await fs.mkdir(path.join(process.cwd(), 'src', 'tests', '__tmp__'), { recursive: true })
    const dir = await fs.mkdtemp(path.join(process.cwd(), 'src', 'tests', '__tmp__', 'zero-content-fallback-'))
    try {
      const file = path.join(dir, 'content.config.mjs')
      await fs.writeFile(file, "export default { collections: {}, mdxDir: 'from-node' }\n")
      // An alias the runner cannot satisfy makes ITS load fail; Node's
      // import() of the same plain .mjs file still works.
      const warnings: string[] = []
      const loader = viteRunnerLoader(dir, { alias: [{ find: /^/, replacement: '/nonexistent-runner-root/' }] }, (m) =>
        warnings.push(m),
      )
      const mod = await loader(file)
      expect((mod.default as { mdxDir: string }).mdxDir).toBe('from-node')
      expect(warnings).toHaveLength(1)
      expect(warnings[0]).toMatch(/^\[Pyreon\] zero-content: Vite could not load the content config content\.config\.mjs, so it was loaded with Node's import\(\) instead/)
      expect(warnings[0]).toContain("Vite's error: ")
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  }, 30_000)

  it('reports the runner error when Node cannot load the config either', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'zero-content-bothfail-'))
    try {
      await fs.writeFile(path.join(dir, 'content.config.ts'), "import { x } from './lib/nope'\nexport default { collections: x }\n")
      const warnings: string[] = []
      const err = await loadConfig(dir, viteRunnerLoader(dir, {}, (m) => warnings.push(m))).catch((e: Error) => e)
      expect((err as Error).message).toMatch(/Failed to load content config content\.config\.ts: .*lib\/nope/)
      expect(warnings).toEqual([])
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  }, 30_000)
})
