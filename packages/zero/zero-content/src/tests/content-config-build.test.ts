// @vitest-environment node
/**
 * Real Vite production builds of small content sites, then the emitted
 * registry queried as production would.
 *
 *   - #5004: a collection name is a user-controlled string that reaches the
 *     generated `virtual:zero-content/collections` module. `docs-en` used to
 *     become `const __docs-en_modules`, and the build failed to parse it.
 *     Every name below must build and stay the key `getCollection` takes —
 *     including two names that mangle to the same binding, reserved words,
 *     a leading digit, non-ASCII and spaces, and a name crafted to break out
 *     of the generated code.
 *   - #5005: the build loads `content.config.ts` through Vite, so imports
 *     resolve as in the app (extensionless, index files), and a config that
 *     fails to load STOPS the build with the file and the cause instead of
 *     shipping empty collections.
 */
import { promises as fs } from 'node:fs'
import path from 'node:path'
import { build } from 'vite'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const { default: content } = await import('../plugin')
const { _resetRegistryForTesting, getCollection } = await import('../runtime')

const SCHEMA = `{ '~standard': { version: 1, vendor: 'test', validate: (value) => ({ value }) } }`
const INJECTION = 'x"]: 0 }); globalThis.__zcPwned = 1; ({ "y'

async function writeFiles(root: string, files: Record<string, string>): Promise<void> {
  for (const [rel, body] of Object.entries(files)) {
    const abs = path.join(root, rel)
    await fs.mkdir(path.dirname(abs), { recursive: true })
    await fs.writeFile(abs, body)
  }
}

async function buildSite(root: string): Promise<void> {
  await build({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: [content({ highlight: false })],
    build: {
      outDir: path.join(root, 'dist'),
      emptyOutDir: true,
      minify: false,
      lib: { entry: path.join(root, 'main.js'), formats: ['es'], fileName: 'main' },
      rollupOptions: { external: [/^@pyreon\//] },
    },
  })
}

const MAIN = `import 'virtual:zero-content/collections'\nexport const loaded = true\n`
const page = (title: string): string => `---\ntitle: ${title}\n---\n\nBody of ${title}.\n`

const fixtureRoot = (name: string): string => path.join(process.cwd(), 'src', 'tests', `__content_config_build_${name}__`)

describe('collection names are only strings (#5004)', () => {
  const ROOT = fixtureRoot('names')
  // name → directory; every collection holds one page titled after its name.
  const NAMES: Record<string, string> = {
    'docs-en': 'a',
    docs_en: 'b',
    'docs.en': 'c',
    class: 'd',
    default: 'e',
    '2024': 'f',
    über: 'g',
    'a b': 'h',
    [INJECTION]: 'i',
  }

  beforeAll(async () => {
    await fs.rm(ROOT, { recursive: true, force: true })
    const collections = Object.entries(NAMES)
      .map(([name, dir]) => `    ${JSON.stringify(name)}: { type: 'pages', path: 'src/content/${dir}', schema },`)
      .join('\n')
    const files: Record<string, string> = {
      'content.config.ts': `const schema = ${SCHEMA}\nexport default {\n  collections: {\n${collections}\n  },\n}\n`,
      'main.js': MAIN,
    }
    for (const dir of Object.values(NAMES)) files[`src/content/${dir}/entry.md`] = page(`Page ${dir}`)
    await writeFiles(ROOT, files)
    vi.stubEnv('NODE_ENV', 'production')
    try {
      await buildSite(ROOT)
    } finally {
      vi.unstubAllEnvs()
    }
    _resetRegistryForTesting()
    await import(/* @vite-ignore */ path.join(ROOT, 'dist', 'main.js'))
  }, 90_000)

  afterAll(async () => {
    await fs.rm(ROOT, { recursive: true, force: true })
  })

  it.each(Object.entries(NAMES))('getCollection(%j) returns that collection', async (name, dir) => {
    const entries = await getCollection(name)
    expect(entries.map((e) => [e.slug, (e.data as { title: string }).title])).toEqual([['entry', `Page ${dir}`]])
  })

  it('a crafted name stays data: nothing it spells runs', () => {
    expect((globalThis as { __zcPwned?: unknown }).__zcPwned).toBeUndefined()
  })
})

describe('content.config.ts resolves like the app, and never fails quietly (#5005)', () => {
  const ROOT = fixtureRoot('load')

  beforeAll(async () => {
    await fs.rm(ROOT, { recursive: true, force: true })
  })
  afterAll(async () => {
    await fs.rm(ROOT, { recursive: true, force: true })
  })

  it('loads a config whose imports are extensionless, index-file and .tsx', async () => {
    await writeFiles(ROOT, {
      'lib/schema.ts': `export const schema = ${SCHEMA}\n`,
      'lib/paths/index.ts': `export const docsPath = 'src/content/docs'\n`,
      'lib/kind.tsx': `export const kind = 'pages' as const\n`,
      'content.config.ts': [
        `import { schema } from './lib/schema'`,
        `import { docsPath } from './lib/paths'`,
        `import { kind } from './lib/kind'`,
        `export default { collections: { docs: { type: kind, path: docsPath, schema } } }`,
        '',
      ].join('\n'),
      'src/content/docs/plain.md': page('Plain'),
      'main.js': MAIN,
    })
    vi.stubEnv('NODE_ENV', 'production')
    try {
      await buildSite(ROOT)
    } finally {
      vi.unstubAllEnvs()
    }
    _resetRegistryForTesting()
    await import(/* @vite-ignore */ `${path.join(ROOT, 'dist', 'main.js')}?v=load`)
    const entries = await getCollection('docs')
    expect(entries.map((e) => e.slug)).toEqual(['plain'])
  }, 90_000)

  it('stops the build with the file and the cause when the config cannot load', async () => {
    await writeFiles(ROOT, {
      'content.config.ts': `import { schema } from './lib/does-not-exist'\nexport default { collections: { docs: { type: 'pages', schema } } }\n`,
      'src/content/docs/plain.md': page('Plain'),
      'main.js': MAIN,
    })
    const failure = await buildSite(ROOT).then(
      () => null,
      (err: Error) => err.message,
    )
    expect(failure).toContain('[Pyreon] zero-content: Failed to load content config content.config.ts')
    expect(failure).toContain('does-not-exist')
  }, 90_000)

  it('stops the build when the config shape is invalid', async () => {
    await writeFiles(ROOT, {
      'content.config.ts': `export default { collections: { docs: { type: 'nope', schema: {} } } }\n`,
      'main.js': MAIN,
    })
    const failure = await buildSite(ROOT).then(
      () => null,
      (err: Error) => err.message,
    )
    expect(failure).toContain(`collection "docs" has invalid type "nope"`)
  }, 90_000)
})
