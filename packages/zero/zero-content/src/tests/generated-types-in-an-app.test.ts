/**
 * An app that adds content by the docs: `.pyreon/**\/*` in the `include` of its
 * tsconfig, and `import 'virtual:zero-content/collections'`. Only the blog
 * starter declared that module, so in every other app `tsc` stopped with
 * TS2882. Real `tsc`, over the files the plugin writes.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { VIRTUAL_COLLECTIONS_ID, VIRTUAL_COMPONENTS_ID } from '../plugin'
import { CONTENT_MODULES, writeContentTypes } from '../type-emit/content-types'

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), '../..')
const TSC = join(PACKAGE, '../../../node_modules/typescript/lib/tsc.js')

/** One run of `tsc`, so one per test. In the coverage run, beside three other packages, a slow machine of CI needs 20 to 35 s for it. */
const ONE_CHECK_MS = process.env.PYREON_COVERAGE_RUN === '1' ? 180_000 : 60_000

let app: string

beforeEach(() => {
  // Inside the package, so that `@pyreon/zero-content` is the package itself.
  const folder = join(PACKAGE, 'src/tests/__tmp__')
  mkdirSync(folder, { recursive: true })
  app = mkdtempSync(join(folder, 'types-'))
})

afterEach(() => {
  rmSync(app, { recursive: true, force: true })
})

function put(file: string, text: string): void {
  mkdirSync(dirname(join(app, file)), { recursive: true })
  writeFileSync(join(app, file), text)
}

/** The errors of `tsc` in the app's own files. */
function errorsWith(include: string, options: Record<string, unknown> = {}): string[] {
  put(
    'tsconfig.json',
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'bundler',
        customConditions: ['bun'],
        jsx: 'preserve',
        jsxImportSource: '@pyreon/core',
        strict: true,
        skipLibCheck: true,
        noEmit: true,
        types: ['node'],
        ...options,
      },
      include: ['src', include],
    }),
  )
  const { status, stderr, stdout } = spawnSync(process.execPath, [TSC, '--pretty', 'false', '-p', app], {
    cwd: app,
    encoding: 'utf8',
  })
  // No errors is an answer only from a check that came to its end.
  expect(status, stderr).not.toBeNull()

  return stdout.split('\n').filter((line) => /^(?:src\/|\.pyreon\/|content\.config|tsconfig)/.test(line))
}

describe('the generated types in an app that is not the blog starter', () => {
  it('declares every virtual module the plugin serves under a fixed name', () => {
    for (const id of [VIRTUAL_COLLECTIONS_ID, VIRTUAL_COMPONENTS_ID]) {
      expect(CONTENT_MODULES).toContain(`declare module '${id}'`)
    }
  })

  it.each([
    ['types the collections and the import that registers them', '.pyreon/**/*', /^$/],
    ['one file is enough, it refers to the other', '.pyreon/content-types.d.ts', /^$/],
    ['without the files the title has no type', 'nothing-there.d.ts', /TS2882[\s\S]*TS\d+/],
  ])('%s', async (_name, include, errors) => {
    expect(existsSync(TSC)).toBe(true)
    put(
      'content.config.ts',
      `import { defineCollection, defineConfig } from '@pyreon/zero-content'
import type { StandardSchemaV1 } from '@pyreon/validation'

declare const schema: StandardSchemaV1<unknown, { title: string }>

export default defineConfig({ collections: { guides: defineCollection({ type: 'pages', schema }) } })
`,
    )
    put(
      'src/page.ts',
      `import 'virtual:zero-content/collections'
import { getCollection } from '@pyreon/zero-content'

export async function titles(): Promise<string[]> {
  const guides = await getCollection('guides')

  // @ts-expect-error -- the schema has no such field; the data is not \`any\`
  guides[0]?.data.nothing

  return guides.map((guide) => guide.data.title)
}
`,
    )
    await writeContentTypes({
      root: app,
      configFile: join(app, 'content.config.ts'),
      collectionNames: ['guides'],
    })

    expect(errorsWith(include).join('\n')).toMatch(errors)
  }, ONE_CHECK_MS)

  it('types a collection that a config has only under a condition', async () => {
    put(
      'content.config.ts',
      `import { defineCollection, defineConfig } from '@pyreon/zero-content'
import type { StandardSchemaV1 } from '@pyreon/validation'

declare const schema: StandardSchemaV1<unknown, { title: string }>
declare const withDrafts: boolean

export default defineConfig({
  collections: {
    guides: defineCollection({ type: 'pages', schema }),
    ...(withDrafts ? { drafts: defineCollection({ type: 'pages', schema }) } : {}),
  },
})
`,
    )
    put(
      'src/page.ts',
      `import { getCollection } from '@pyreon/zero-content'

export const titles = async (): Promise<string[]> => (await getCollection('drafts')).map((draft) => draft.data.title)
`,
    )
    await writeContentTypes({
      root: app,
      configFile: join(app, 'content.config.ts'),
      collectionNames: ['guides', 'drafts'],
    })

    expect(errorsWith('.pyreon/**/*', { skipLibCheck: false })).toEqual([])
  }, ONE_CHECK_MS)

  it('keeps a config open for more collections, and closed for a mistyped option', () => {
    put(
      'src/config.ts',
      `import { defineCollection, defineConfig } from '@pyreon/zero-content'
import type { StandardSchemaV1 } from '@pyreon/validation'

declare const schema: StandardSchemaV1<unknown, { title: string }>
declare const name: string

const guides = defineCollection({ type: 'pages', schema })
const config = defineConfig({ collections: { guides } })
config.collections['drafts'] = guides
config.collections.archive = guides
export const one = config.collections[name]?.path
export const typed: StandardSchemaV1<unknown, { title: string }> = config.collections.guides.schema
export const none = defineConfig({ mdxDir: 'src/mdx' }).collections[name]
// @ts-expect-error -- the option is called \`mdxDir\`
export const wrong = defineConfig({ mdxDirectory: 'src/mdx' })
// @ts-expect-error -- the option is called \`searchable\`
export const typo = defineConfig({ collections: { guides: { type: 'pages', schema, serchable: true } } })
`,
    )

    expect(errorsWith('src')).toEqual([])
  }, ONE_CHECK_MS)
})
