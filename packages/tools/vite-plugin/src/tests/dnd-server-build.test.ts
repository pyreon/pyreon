// A production server build of an app with `@pyreon/dnd` has to start in Node.
//
// `@pyreon/dnd` imports `@atlaskit/pragmatic-drag-and-drop/adapter/element-adapter`: a folder with a package.json of its
// own, which a bundler resolves and Node's ESM loader refuses. Vite keeps a dependency outside the server bundle when it
// resolves from the app's root. npm puts it there; in this repository it is not, so only this fixture shows the fault.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { build } from 'vite'
import { afterAll, expect, it } from 'vitest'
import pyreon from '../index'

const DND = resolve(import.meta.dirname, '../../../../fundamentals/dnd')
const app = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-dnd-server-')))

mkdirSync(join(app, 'node_modules', '@pyreon'), { recursive: true })
symlinkSync(DND, join(app, 'node_modules', '@pyreon', 'dnd'), 'dir')
symlinkSync(join(DND, 'node_modules', '@atlaskit'), join(app, 'node_modules', '@atlaskit'), 'dir')
writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'app', type: 'module' }))
writeFileSync(join(app, 'entry.js'), "import * as dnd from '@pyreon/dnd'\nconsole.log('hooks:', Object.keys(dnd).join(' '))\n")

afterAll(() => rmSync(app, { recursive: true, force: true }))

it('bundles the drag library, so the built server file starts in Node', async () => {
  await build({
    root: app,
    configFile: false,
    logLevel: 'silent',
    plugins: [pyreon()],
    resolve: { conditions: ['bun'] },
    build: { ssr: 'entry.js', outDir: 'out', minify: false },
  })

  const { status, stdout, stderr } = spawnSync('node', [join(app, 'out', 'entry.js')], { encoding: 'utf8', timeout: 30_000 })
  expect(stderr).toBe('')
  expect(stdout).toContain('useSortable')
  expect(status).toBe(0)
})
