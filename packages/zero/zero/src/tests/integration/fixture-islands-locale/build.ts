/**
 * Builds the localized islands-only fixture (`zero({ i18n })` and
 * `hydrate = 'islands'`) with zero's SOURCE as an SSG site: the build-output
 * test (`islands-locale-build.test.ts`) and the `zero-islands-only` e2e suite
 * both call it, so they assert on the same output.
 *
 *   bun packages/zero/zero/src/tests/integration/fixture-islands-locale/build.ts <outDir>
 */
import { resolve } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { build } from 'vite'
import { zeroPlugin } from '../../../vite-plugin'
import { testCacheDir } from '../../vite-test-cache'

export const FIXTURE = import.meta.dirname

export async function buildIslandsLocaleFixture(outDir: string): Promise<void> {
  await build({
    cacheDir: testCacheDir(),
    root: FIXTURE,
    configFile: false,
    logLevel: 'error',
    plugins: [pyreon(), ...zeroPlugin({ mode: 'ssg', i18n: { locales: ['en', 'de', 'ar'], defaultLocale: 'en' } })],
    resolve: { conditions: ['bun'] },
    build: { outDir, emptyOutDir: true },
  })
}

if (import.meta.main) await buildIslandsLocaleFixture(resolve(process.argv[2] ?? resolve(FIXTURE, 'dist')))
