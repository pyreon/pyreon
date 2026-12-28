import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { defineNodeConfig } from '../node.ts'

const repoRoot = resolve(import.meta.dirname, '../../../../..')
const plugin = { name: 'answer' }

it('keeps the module cache for a config without plugins', () => {
  expect(defineNodeConfig().test?.fsModuleCache).toBeUndefined()
  expect(defineNodeConfig({ overrides: { plugins: [] } }).test?.fsModuleCache).toBeUndefined()
})

it('lets a config with plugins turn the module cache on by itself', () => {
  const config = defineNodeConfig({ overrides: { plugins: [plugin], test: { fsModuleCache: true } } })
  expect(config.test?.fsModuleCache).toBe(true)
})

// The plugin's output changes while its name, the config and every file stay the same, as after an edit in the compiler.
it('a changed plugin compiles the tests again', { timeout: 60_000 }, () => {
  const root = mkdtempSync(join(tmpdir(), 'plugin-output-'))
  symlinkSync(join(repoRoot, 'node_modules'), join(root, 'node_modules'), 'junction')
  mkdirSync(join(root, 'src'))
  writeFileSync(join(root, 'package.json'), '{"type":"module","private":true}')
  writeFileSync(join(root, 'src/answer.ts'), `export const answer = 'ANSWER'`)
  writeFileSync(
    join(root, 'src/answer.test.ts'),
    `import { answer } from './answer'\nit('has the output of this run', () => expect(answer).toBe(process.env.ANSWER))`,
  )
  // A cache of its own: `node_modules` is the repo's, and other runs use the cache in there.
  writeFileSync(
    join(root, 'vitest.config.ts'),
    `import { defineNodeConfig } from ${JSON.stringify(resolve(import.meta.dirname, '../index.ts'))}
export default defineNodeConfig({
  overrides: {
    cacheDir: ${JSON.stringify(join(root, '.vite'))},
    test: { fsModuleCachePath: ${JSON.stringify(join(root, '.vitest-cache'))} },
    plugins: [{
      name: 'answer',
      transform: (code, id) => (id.endsWith('/answer.ts') ? code.replace('ANSWER', process.env.ANSWER) : null),
    }],
  },
})`,
  )

  const run = (ANSWER: string) => {
    const child = spawnSync('node', [join(repoRoot, 'node_modules/vitest/vitest.mjs'), 'run', '--maxWorkers=1'], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, ANSWER },
    })

    return { status: child.status, output: child.stdout + child.stderr }
  }

  for (const answer of ['one', 'two']) {
    const { status, output } = run(answer)
    expect(status, output).toBe(0)
  }
})
