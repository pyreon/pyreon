/**
 * Builds an app with users and islands-only pages with zero's SOURCE, rendered
 * per request (node adapter): what such a page does when the user signs out in
 * another tab, in the `zero-islands-only` e2e suite.
 *
 *   bun packages/zero/zero/src/tests/integration/fixture-islands-users/build.ts <outDir> <port>
 */
import { resolve } from 'node:path'
import pyreon from '@pyreon/vite-plugin'
import { build } from 'vite'
import { zeroPlugin } from '../../../vite-plugin'
import { testCacheDir } from '../../vite-test-cache'

const FIXTURE = import.meta.dirname
const [outDir = 'dist', port = '5247'] = process.argv.slice(2)

await build({
  cacheDir: testCacheDir(),
  root: FIXTURE,
  configFile: false,
  logLevel: 'error',
  plugins: [pyreon(), ...zeroPlugin({ mode: 'ssr', port: Number(port) })],
  resolve: { conditions: ['bun'] },
  build: { outDir: resolve(outDir), emptyOutDir: true },
})
