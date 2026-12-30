/** Projects on disk with a compat layer, for the tests that ask which layer runs a file. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll } from 'vitest'
import type { CompatLayer } from '../utils/compat-layer'

const root = mkdtempSync(join(tmpdir(), 'lint-compat-'))
let projects = 0

afterAll(() => rmSync(root, { recursive: true, force: true }))

export const configWith = (options: string): string =>
  `import pyreon from '@pyreon/vite-plugin'\nimport { defineConfig } from 'vite'\n\nexport default defineConfig({ plugins: [pyreon(${options})] })\n`

interface Project {
  /** The text of `vite.config.ts`, none when left out. */
  vite?: string
  dependencies?: readonly CompatLayer[]
  /** More packages that it depends on. */
  packages?: readonly string[]
  name?: string
  /** Its other files, by their path in it. */
  files?: Readonly<Record<string, string>>
  /** The path of the file that is returned. */
  file?: string
}

/** A project on disk that a server renders. Returns the path of a file in its `src`, or of `file`. */
export function project({ vite, dependencies = [], packages = [], name = 'my-app', files = {}, file: path = 'src/Tasks.tsx' }: Project): string {
  const dir = join(root, `p${projects++}`)
  const file = join(dir, path)
  mkdirSync(dirname(file), { recursive: true })
  for (const [at, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, at)), { recursive: true })
    writeFileSync(join(dir, at), text)
  }
  const deps = Object.fromEntries([...dependencies.map((layer) => `@pyreon/${layer}-compat`), ...packages].map((dependency) => [dependency, '*']))
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, dependencies: { '@pyreon/core': '*', '@pyreon/elements': '*', '@pyreon/query': '*', '@pyreon/runtime-server': '*', ...deps } }))
  if (vite !== undefined) writeFileSync(join(dir, 'vite.config.ts'), vite)

  return file
}

/** The same in an app that `layer` runs. */
export const inLayer = (layer: CompatLayer, ...packages: string[]): string =>
  project({ vite: configWith(`{ compat: '${layer}' }`), dependencies: [layer], packages })
