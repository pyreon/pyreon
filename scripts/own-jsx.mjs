import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

/**
 * The JSX of our own packages, compiled with our own compiler.
 *
 * A plain JSX transform writes `jsx('div', { class: props.class ?? 'row' })`: the prop is read once, when the component
 * runs, and a signal behind it changes nothing. The compiler writes `class: () => props.class ?? 'row'`, as it does for
 * an app. So the code of a package follows the same rules as the code of an app.
 *
 * A package is on the list when its `vl-tools.config.mjs` has `plugins: [ownJsx()]`. The build takes the plugin from
 * there, and `@pyreon/vitest-config` compiles the source of the same packages for every test, so the tests see what
 * ships. The hash of the compiler is a part of the hash of these packages (`bootstrap-hash.ts`).
 *
 * `ssr: true` keeps the `jsx()` calls and makes no templates: one file for the browser, the server and every bundler.
 */

const COMPILER = resolve(import.meta.dirname, '../packages/core/compiler')

/**
 * The JavaScript backend of the compiler, from its SOURCE: no build has to come first, and no build can be an old one.
 * `version` says what these packages are compiled with: the compiler and this file.
 */
export const readCompiler = () => {
  const code = execFileSync('bun', ['build', './src/jsx.ts', '--target=node', '--packages=external'], {
    cwd: COMPILER,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  })
  const version = createHash('sha1').update(code).update(readFileSync(import.meta.filename)).digest('hex').slice(0, 12)

  return { code, version }
}

/** Node cannot import the source, and a file can import `magic-string` and `oxc-parser` only from below the compiler. */
const loadCompiler = async ({ code, version }, again = true) => {
  const folder = join(COMPILER, 'node_modules/.cache/own-jsx')
  const name = `${version}.mjs`
  if (!existsSync(join(folder, name))) {
    mkdirSync(folder, { recursive: true })
    // Not the file of another process that is at the same place now.
    for (const old of readdirSync(folder)) if (old.endsWith('.mjs') && old !== name) rmSync(join(folder, old), { force: true })
    const part = join(folder, `${version}-${process.pid}.tmp`)
    writeFileSync(part, code)
    renameSync(part, join(folder, name))
  }

  try {
    return await import(pathToFileURL(join(folder, name)).href + (again ? '' : '?again'))
  } catch (error) {
    // A process with another version of the compiler has removed the file since. Write it once more.
    if (!again || existsSync(join(folder, name))) throw error

    return loadCompiler({ code, version }, false)
  }
}

export function ownJsx() {
  const compiler = readCompiler()
  let loaded

  return {
    // Vitest knows a plugin by its name when it takes a compiled file from its cache, so the name has the version.
    name: `pyreon:own-jsx@${compiler.version}`,
    enforce: 'pre',
    transform: {
      filter: { id: /\.tsx$/ },
      async handler(code, id) {
        loaded ??= loadCompiler(compiler)
        const { transformJSX_JS } = await loaded
        const { code: compiled, map } = transformJSX_JS(code, id, { ssr: true })

        return { code: compiled, map: map ?? null }
      },
    },
  }
}

/** The folders of the packages on the list. */
export const packagesWithOwnJsx = (root) =>
  readdirSync(join(root, 'packages'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap(({ name }) => readdirSync(join(root, 'packages', name)).map((folder) => join(root, 'packages', name, folder)))
    .filter(usesOwnJsx)

const COMMENT = /\/\*[\s\S]*?\*\/|\/\/.*/g

/** Whether the config of a package calls the plugin. A call in a comment is none. */
export const usesOwnJsx = (folder) => {
  const config = join(folder, 'vl-tools.config.mjs')

  return existsSync(config) && /\bownJsx\(/.test(readFileSync(config, 'utf8').replace(COMMENT, ''))
}
