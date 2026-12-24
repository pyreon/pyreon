import { describe, expect, it } from 'vitest'
import { type PackageManifest, droppableImports } from '../../../../../scripts/side-effect-imports'

const entries = { bun: './src/setup.ts', import: './lib/setup.js', types: './lib/types/setup.d.ts' }

function dropped(text: string, sideEffects: unknown): string[] {
  const manifest: PackageManifest = {
    sideEffects,
    exports: { '.': './lib/index.js', './setup': entries, './styles.css': './styles.css' },
  }

  return droppableImports(text, new Map([['@pyreon/x', manifest]])).map((d) => d.file)
}

describe('droppableImports', () => {
  it('names the files a package has to list', () => {
    expect(dropped("import '@pyreon/x/setup'", false)).toEqual(['./src/setup.ts', './lib/setup.js'])
    expect(dropped("import '@pyreon/x/setup'", ['./src/setup.ts'])).toEqual(['./lib/setup.js'])
    expect(dropped("import '@pyreon/x/setup'", ['./src/setup.ts', './lib/setup.js'])).toEqual([])
    expect(dropped("import '@pyreon/x/setup'", true)).toEqual([])
  })

  it('reads a pattern for a kind of file', () => {
    expect(dropped("import '@pyreon/x/styles.css'", ['**/*.css'])).toEqual([])
    expect(dropped("import '@pyreon/x/setup'", ['**/*.css'])).toHaveLength(2)
  })

  it('finds the import in docs, in messages and in injected code', () => {
    expect(dropped('1. Add this:\n\n```ts\nimport "@pyreon/x"\n```', false)).toEqual([
      './lib/index.js',
    ])
    expect(dropped("`Add \\`import '@pyreon/x'\\` once`", false)).toEqual(['./lib/index.js'])
    expect(dropped("append(`\\nimport '@pyreon/x';\\n`)", false)).toEqual(['./lib/index.js'])
    expect(dropped("'Add `import \\'@pyreon/x\\'` once'", false)).toEqual(['./lib/index.js'])
  })

  it('leaves everything else alone', () => {
    expect(dropped("import { a } from '@pyreon/x'", false)).toEqual([])
    expect(dropped("const a = await import('@pyreon/x')", false)).toEqual([])
    expect(dropped('failed to resolve import "@pyreon/x"', false)).toEqual([])
    expect(dropped("import '@pyreon/other'", false)).toEqual([])
    expect(dropped("import '@pyreon/x/unknown'", false)).toEqual([])
  })
})
