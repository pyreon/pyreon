/**
 * Builds the route-styles fixture with zero's SOURCE. As a script (the e2e suite `zero-page-styles`):
 *
 *   bun build.ts <outDir> '<zero options as JSON>' ['<Vite config as JSON>']
 */
import { resolve } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { type UserConfig, build } from 'vite'
import { testCacheDir } from '../../vite-test-cache'
import type { ZeroConfig } from '../../../types'
import { zeroPlugin } from '../../../vite-plugin'

const FIXTURE = import.meta.dirname

/** `zero` is the app's `zero({ … })`, `vite` what its Vite config adds, `root` another app than this one. */
export async function buildRouteStylesFixture(outDir: string, zero: ZeroConfig, vite: Omit<UserConfig, 'cacheDir'> = {}, root = FIXTURE): Promise<void> {
  await build({
    cacheDir: testCacheDir(),
    ...vite,
    root,
    configFile: false,
    logLevel: 'error',
    plugins: [pyreon(), ...zeroPlugin(zero), vite.plugins],
    resolve: { conditions: ['bun'] },
    define: { 'globalThis.__PYREON_USERS__': 'false' },
    build: { assetsInlineLimit: 0, ...vite.build, outDir, emptyOutDir: true },
  })
}

if (import.meta.main) {
  const [outDir, zero, vite] = process.argv.slice(2)
  await buildRouteStylesFixture(resolve(outDir ?? 'dist'), JSON.parse(zero ?? '{}') as ZeroConfig, JSON.parse(vite ?? '{}') as UserConfig)
}
