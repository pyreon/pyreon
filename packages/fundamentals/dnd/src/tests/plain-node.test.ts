// The package has to load in Node without a bundler: in a script, in a server that keeps its dependencies outside, in a
// test runner. The entries of the drag library are folders with a package.json of their own. A bundler and `require()`
// open them, Node's `import` does not. So the sources import `#drag/…`, and the `imports` of our package.json say what
// that is: for a bundler the entry itself, for Node the file that the entry names.
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join, posix, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(import.meta.dirname, '../..')
const read = (...path: string[]) => readFileSync(join(root, ...path), 'utf8')

const { imports, dependencies } = JSON.parse(read('package.json')) as {
  imports: Record<string, Record<string, string>>
  dependencies: Record<string, string>
}

const sources = readdirSync(join(root, 'src')).filter((file) =>
  /^(?!.*\.test\.|manifest\.).*\.tsx?$/.test(file),
)

// [what is imported, from where] of every value import in the sources
const wanted = sources.flatMap((file) =>
  [...read('src', file).matchAll(/^import \{([^}]+)\} from '([^']+)'/gm)].map(
    ([, names, from]) => ({
      file,
      from: from!,
      names: names!.split(',').map((name) => name.trim()),
    }),
  ),
)

const drag = wanted.filter(({ from }) => from.startsWith('#drag/'))

describe('the drag library in plain Node', () => {
  it('is imported through #drag only', () => {
    expect(drag.length).toBeGreaterThan(0)
    expect(wanted.filter(({ from }) => from.startsWith('@atlaskit/'))).toEqual([])
    expect(Object.keys(imports).sort()).toEqual([...new Set(drag.map(({ from }) => from))].sort())
  })

  it('is the entry for a bundler and the file behind it for Node', () => {
    for (const [name, target] of Object.entries(imports)) {
      const entry = target.default!
      const main = (JSON.parse(read('node_modules', entry, 'package.json')) as { main: string })
        .main

      expect(Object.keys(dependencies)).toContain(entry.split('/').slice(0, 2).join('/'))
      expect({ [name]: target }).toEqual({
        [name]: { module: entry, node: posix.join(entry, main), default: entry },
      })
    }
  })

  it('has every name we import', () => {
    const lines = drag.map(
      ({ from, names }, i) =>
        `import { ${names.map((name) => `${name} as ${name}${i}`).join(', ')} } from '${from}'`,
    )
    const { status, stderr } = spawnSync(
      'node',
      ['--input-type=module', '--eval', lines.join('\n')],
      {
        cwd: root,
        encoding: 'utf8',
        timeout: 20_000,
      },
    )

    expect(stderr).toBe('')
    expect(status).toBe(0)
  })
})
