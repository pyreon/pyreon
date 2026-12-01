/**
 * Renders the locale-matching data (`src/locale-data.ts`, CLDR) and the shared
 * case table (`src/tests/locale-match-cases.ts`) into the Swift and Kotlin
 * runtimes and test suites. The rendering lives in
 * `src/tests/locale-data-codegen.ts`; `src/tests/locale-match.test.ts` runs the
 * same check, so a drift fails the suite.
 *
 *   bun scripts/gen-locale-data.ts           # exit 1 when a block drifted
 *   bun scripts/gen-locale-data.ts --write   # rewrite the blocks
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expectedSources, ROOT } from '../src/tests/locale-data-codegen'

const write = process.argv.includes('--write')
let drifted = 0
for (const [file, expected] of expectedSources()) {
  const path = resolve(ROOT, file)
  if (readFileSync(path, 'utf8') === expected) continue
  drifted++
  if (write) writeFileSync(path, expected)
  console.log(`${write ? 'wrote' : 'drifted'}: ${file}`)
}
if (drifted > 0 && !write) {
  console.error('[Pyreon] the native locale tables drifted from their TS source. Run: bun scripts/gen-locale-data.ts --write')
  process.exit(1)
}
