/**
 * Virtual collections module renderer — pure function tested against
 * sample configs. The plugin integration tests cover the full runtime
 * loop separately.
 */
import { parseAst } from 'vite'
import { describe, expect, it } from 'vitest'
import { collectionFromMetaId, metaModuleId, renderVirtualCollections } from '../virtual-collections'
import { renderContentTypes } from '../type-emit/content-types'

describe('renderVirtualCollections', () => {
  it('emits an empty registry when no collections are defined', () => {
    const out = renderVirtualCollections({
      config: { collections: {} },
      root: '/abs/proj',
    })
    expect(out).toContain('_setRegistry({})')
    expect(out).toContain('No collections defined')
  })

  it('emits one import.meta.glob per collection', () => {
    const out = renderVirtualCollections({
      config: {
        collections: {
          docs: { type: 'pages', schema: {} },
          blog: { type: 'data', schema: {} },
        },
      },
      root: '/abs/proj',
    })
    expect(out).toContain(
      `const __docs_modules = import.meta.glob("/src/content/docs/**/*.{md,mdx}")`,
    )
    expect(out).toContain(
      `const __blog_modules = import.meta.glob("/src/content/blog/**/*.{md,mdx}")`,
    )
  })

  it('honours an explicit collection path override', () => {
    const out = renderVirtualCollections({
      config: {
        collections: {
          docs: { type: 'pages', schema: {}, path: 'content/d' },
        },
      },
      root: '/abs/proj',
    })
    expect(out).toContain(
      `import.meta.glob("/content/d/**/*.{md,mdx}")`,
    )
  })

  it('wraps each collection in a registry entry with type + loaders', () => {
    const out = renderVirtualCollections({
      config: {
        collections: {
          docs: { type: 'pages', schema: {} },
        },
      },
      root: '/abs/proj',
    })
    expect(out).toContain('"docs": {')
    expect(out).toContain('name: "docs"')
    expect(out).toContain('type: "pages"')
    expect(out).toContain('loaders: Object.fromEntries(')
  })
})

describe('renderContentTypes', () => {
  it('emits an empty CollectionSchemas augmentation when no names', () => {
    const out = renderContentTypes({
      configFile: '/abs/proj/content.config.ts',
      collectionNames: [],
      root: '/abs/proj',
    })
    expect(out).toContain(`declare module '@pyreon/zero-content'`)
    expect(out).toContain('interface CollectionSchemas {')
  })

  it('emits one type entry per collection', () => {
    const out = renderContentTypes({
      configFile: '/abs/proj/content.config.ts',
      collectionNames: ['docs', 'blog'],
      root: '/abs/proj',
    })
    // PR-E audit C6 — `typeof import('...')` (type position) instead
    // of `ContentConfig.default.collections...` so the file works
    // under both `moduleResolution: bundler` AND `nodenext` without
    // needing `allowImportingTsExtensions`.
    expect(out).toContain(`"docs": InferSchemaOutput<`)
    expect(out).toContain(
      `NonNullable<(typeof import("../content.config"))['default']['collections']["docs"]>['schema']`,
    )
    expect(out).toContain(`"blog": InferSchemaOutput<`)
    expect(out).toContain(
      `NonNullable<(typeof import("../content.config"))['default']['collections']["blog"]>['schema']`,
    )
  })

  it('writes an import of the schema helper', () => {
    const out = renderContentTypes({
      configFile: '/abs/proj/content.config.ts',
      collectionNames: ['docs'],
      root: '/abs/proj',
    })
    expect(out).toContain(
      `import type { InferSchemaOutput } from '@pyreon/zero-content/schema'`,
    )
  })

  it('imports the user content config relatively from .pyreon/', () => {
    const out = renderContentTypes({
      configFile: '/abs/proj/content.config.ts',
      collectionNames: ['docs'],
      root: '/abs/proj',
    })
    // Generated file lives in /abs/proj/.pyreon/ — the relative
    // path back to the config is "../content.config". PR-E audit
    // C6 changed the form to `typeof import()`.
    expect(out).toContain(
      `(typeof import("../content.config"))`,
    )
  })
})

describe('renderVirtualCollections — any collection name (#5004)', () => {
  const schema = {}
  const NAMES = ['docs-en', 'docs_en', 'docs.en', 'class', 'default', '2024', 'über', 'a b', '_setRegistry', '__zcSlug', 'x"]: 0 }); globalThis.pwned = 1; ({ "y']

  it('emits a module that parses, one distinct binding per collection, original names as keys', () => {
    const out = renderVirtualCollections({
      config: { collections: Object.fromEntries(NAMES.map((n, i) => [n, { type: 'pages', path: `src/content/c${i}`, schema }])) },
      root: '/abs/proj',
    })
    expect(() => parseAst(out)).not.toThrow()
    const bindings = [...out.matchAll(/^const (\S+) = import\.meta\.glob/gm)].map((m) => m[1])
    expect(new Set(bindings).size).toBe(NAMES.length)
    // (Object key order puts the integer-like `2024` first.)
    expect(bindings).toEqual(expect.arrayContaining(['__2024_modules', '__docs_en_modules', '__docs_en_modules_', '__docs_en_modules__', '__class_modules']))
    for (const name of NAMES) expect(out).toContain(`name: ${JSON.stringify(name)},`)
    // Exactly one top-level call: `_setRegistry(...)`. A name that broke out
    // of its literal would add a statement.
    const calls = (parseAst(out).body as Array<{ type: string }>).filter((n) => n.type === 'ExpressionStatement')
    expect(calls).toHaveLength(1)
  })

  it('keeps the binding of an ordinary name unchanged', () => {
    const out = renderVirtualCollections({ config: { collections: { docs: { type: 'pages', schema } } }, root: '/abs/proj' })
    expect(out).toContain('const __docs_modules = import.meta.glob(')
    expect(out).toContain('meta: () => import("virtual:zero-content/meta/docs")')
  })

  it('encodes the metadata module id, and decodes it back', () => {
    expect(metaModuleId('docs-en')).toBe('virtual:zero-content/meta/docs-en')
    expect(metaModuleId('a b?')).toBe('virtual:zero-content/meta/a!20b!3F')
    expect(metaModuleId('hi!')).toBe('virtual:zero-content/meta/hi!21')
    for (const name of NAMES) expect(collectionFromMetaId('\0' + metaModuleId(name))).toBe(name)
    expect(collectionFromMetaId('\0virtual:zero-content/meta/%E0%A4%A')).toBeNull()
    expect(collectionFromMetaId('\0virtual:zero-content/meta/!E0!A4')).toBeNull()
    expect(collectionFromMetaId('\0virtual:zero-content/meta/a!2')).toBeNull()
    expect(collectionFromMetaId('\0virtual:zero-content/collections')).toBeNull()
  })
})
