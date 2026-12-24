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

let app: string

beforeEach(() => {
  // Inside the package, so that `@pyreon/zero-content` is the package itself.
  app = mkdtempSync(join(PACKAGE, '.tmp-types-'))
})

afterEach(() => {
  rmSync(app, { recursive: true, force: true })
})

function put(file: string, text: string): void {
  mkdirSync(dirname(join(app, file)), { recursive: true })
  writeFileSync(join(app, file), text)
}

/** The errors of `tsc` in the app's own files. */
function errorsWith(include: string): string[] {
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
      },
      include: ['src', include],
    }),
  )
  const { stdout } = spawnSync(process.execPath, [TSC, '--pretty', 'false', '-p', app], {
    cwd: app,
    encoding: 'utf8',
  })

  return stdout.split('\n').filter((line) => /^(?:src\/|tsconfig)/.test(line))
}

describe('the generated types in an app that is not the blog starter', () => {
  it('declares every virtual module the plugin serves under a fixed name', () => {
    for (const id of [VIRTUAL_COLLECTIONS_ID, VIRTUAL_COMPONENTS_ID]) {
      expect(CONTENT_MODULES).toContain(`declare module '${id}'`)
    }
  })

  it('types the collections and the import that registers them', async () => {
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

  return guides.map((guide) => guide.data.title)
}
`,
    )
    await writeContentTypes({
      root: app,
      configFile: join(app, 'content.config.ts'),
      collectionNames: ['guides'],
    })

    expect(errorsWith('.pyreon/**/*')).toEqual([])
    // The one file is enough too: `.pyreon/tsconfig.json` includes only that.
    expect(errorsWith('.pyreon/content-types.d.ts')).toEqual([])
    // And they are read: without them the title has no type.
    expect(errorsWith('nothing-there.d.ts').join('\n')).toMatch(/TS2882[\s\S]*TS\d+/)
  }, 60_000)
})
