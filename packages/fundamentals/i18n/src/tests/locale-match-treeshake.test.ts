// "An app that only uses createI18n pays nothing for matchLocale." The bundle
// budget cannot say that: it measures the whole entry. This bundles the BUILT
// entries the way an app does and looks for the matcher's CLDR data.
//
// Markers are STRING LITERALS from `locale-data.ts`, never identifiers: names
// are minified, so a check on `matchLocale` would pass against a bundle that
// holds the whole matcher.
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'esbuild'
import { describe, expect, it } from 'vitest'
import { hasBuiltLib } from '@pyreon/test-utils/built-lib'
import { LANGUAGE_ALIASES, REGION_PARENTS } from '../locale-data'

const LIB = join(import.meta.dirname, '..', '..', 'lib')
const MAIN = join(LIB, 'index.js')
const CORE = join(LIB, 'core.js')

/** The en-150 children list and an alias replacement: data only the matcher holds. */
const MARKERS = [REGION_PARENTS.find(([parent]) => parent === 'en-150')![1], LANGUAGE_ALIASES.sh!]

async function bundle(imports: readonly string[], from: string): Promise<string> {
  const entry = join(import.meta.dirname, `__ts-entry-${imports.join('-')}-${from.endsWith('core.js') ? 'core' : 'main'}.ts`)
  writeFileSync(entry, `export { ${imports.join(', ')} } from '${from.replace(/\\/g, '/')}'\n`)
  try {
    const out = await build({
      entryPoints: [entry],
      bundle: true,
      minify: true,
      treeShaking: true,
      format: 'esm',
      platform: 'browser',
      external: ['@pyreon/*'],
      define: { 'process.env.NODE_ENV': '"production"' },
      write: false,
    })

    return out.outputFiles[0]!.text
  } finally {
    rmSync(entry, { force: true })
  }
}

const present = (code: string): string[] => MARKERS.filter((m) => code.includes(`"${m}"`) || code.includes(`'${m}'`))

describe.skipIf(!hasBuiltLib(MAIN, "matchLocale's tree-shaking"))('matchLocale — tree-shaken from apps that do not call it', () => {
  it('importing matchLocale brings the CLDR data (the markers are load-bearing)', async () => {
    expect(present(await bundle(['matchLocale'], MAIN))).toEqual(MARKERS)
    expect(present(await bundle(['matchLocale'], CORE))).toEqual(MARKERS)
  })

  it('an app that imports only createI18n bundles none of it', async () => {
    expect(present(await bundle(['createI18n'], MAIN))).toEqual([])
    expect(present(await bundle(['createI18n'], CORE))).toEqual([])
  })

  it('nor does one that imports the provider and the Trans component', async () => {
    expect(present(await bundle(['createI18n', 'I18nProvider', 'useI18n', 'Trans'], MAIN))).toEqual([])
  })
})
