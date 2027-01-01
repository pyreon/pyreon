/**
 * A new `--compat` project with a component of its framework, written as its
 * users write it, has no lint error. Its `doctor:ci` script runs the same rules.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { lint } from '@pyreon/lint'
import { ORDINARY_COMPONENTS } from '@pyreon/test-utils/ordinary-components'
import { afterAll, describe, expect, it } from 'vitest'
import { scaffold } from '../scaffold'
import type { ProjectConfig } from '../templates'

const dirs: string[] = []

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

async function errorsWith(compat: ProjectConfig['compat'], component: string): Promise<string[]> {
  const targetDir = mkdtempSync(join(tmpdir(), 'cz-compat-lint-'))
  dirs.push(targetDir)
  await scaffold({
    name: 'compat-app',
    targetDir,
    template: 'app',
    renderMode: 'ssr-stream',
    adapter: 'vercel',
    features: [],
    packageStrategy: 'meta',
    integrations: [],
    aiTools: [],
    compat,
    lint: true,
    typedRoutes: false,
  })
  writeFileSync(join(targetDir, 'src/Tasks.tsx'), component)
  const { files } = await lint({ paths: [join(targetDir, 'src')], config: join(targetDir, '.pyreonlintrc.json') })

  return files.flatMap((file) => file.diagnostics.filter((d) => d.severity === 'error').map((d) => d.ruleId))
}

describe('a new compat project with a component of its framework', () => {
  it.each(['react', 'preact', 'vue', 'solid'] as const)('has no lint error with --compat %s', async (compat) => {
    expect(await errorsWith(compat, ORDINARY_COMPONENTS[compat])).toEqual([])
  })

  it('has them without --compat', async () => {
    expect(await errorsWith('none', ORDINARY_COMPONENTS.react)).toContain('pyreon/no-classname')
  })
})
