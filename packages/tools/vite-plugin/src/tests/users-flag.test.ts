/**
 * Whether an app has users that sign out, read from its sources and from the
 * packages it uses (`globalThis.__PYREON_USERS__`, `users-flag.ts`), and
 * whether a finished file has `resetScope` or `<UserScope>` in it. A wrong "no"
 * would leave the data of a user behind, so every doubt has to answer "yes".
 * Which builds are asked at all is in `users-flag-build.test.ts`.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { _NO_USERS } from '@pyreon/reactivity/internal'
import { afterEach, describe, expect, it } from 'vitest'
import { mayHaveUsers, usesReset } from '../users-flag'

const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const PAGE = 'export default function P() { return null }\n'

function project(): string {
  const root = mkdtempSync(join(tmpdir(), 'pyreon-users-flag-'))
  dirs.push(root)
  mkdirSync(join(root, 'src'))
  writeFileSync(join(root, 'src/index.tsx'), PAGE)

  return root
}

/** A project whose package.json depends on `deps`, each installed under node_modules. */
function withDeps(deps: Record<string, { pkg: object; files: Record<string, string> }>, rootDeps = Object.keys(deps)): string {
  const root = project()
  writeFileSync(join(root, 'package.json'), JSON.stringify({ dependencies: Object.fromEntries(rootDeps.map((d) => [d, '*'])) }))
  for (const [name, { pkg, files }] of Object.entries(deps)) {
    const dir = join(root, 'node_modules', name)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, ...pkg }))
    for (const [rel, src] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, rel)), { recursive: true })
      writeFileSync(join(dir, rel), src)
    }
  }

  return root
}

describe('mayHaveUsers', () => {
  /** Whether a project with one page and this file has users. */
  const says = (source: string, file = 'src/app.ts'): boolean => {
    const root = withDeps({})
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), source)

    return mayHaveUsers(root)
  }

  it.each([
    ['a direct import of resetScope', "import { resetScope } from '@pyreon/reactivity'\n"],
    ['a renamed import', "import { resetScope as signOff } from '@pyreon/reactivity'\n"],
    ['a re-export', "export { resetScope as signOff } from '@pyreon/reactivity'\n"],
    ['everything re-exported', "export * from '@pyreon/reactivity'\n"],
    ['everything re-exported under a name', "export * as core from '@pyreon/core'\n"],
    ['everything imported', "import * as r from '@pyreon/reactivity'\nr['reset' + 'Scope']('user')\n"],
    ['a dynamic import', "const { [name]: run } = await import('@pyreon/reactivity')\n"],
    ['a dynamic import in a template', 'const all = await import(`@pyreon/core`)\n'],
    ['a dynamic import after a comment', "const all = await import(/* @vite-ignore */ '@pyreon/core')\n"],
    ['a module only known when it runs', 'export const load = (name: string) => import(name)\n'],
    ['a module only known when it runs, after a comment', 'export const load = (name: string) => import(/* @vite-ignore */ name)\n'],
    ['a module only known when it runs, after a comment before the parenthesis', 'export const load = (name: string) => import/* @vite-ignore */(name)\n'],
    ['a module under an alias with a name only known when it runs', 'export const load = (name: string) => import(`@/plugins/${name}.ts`)\n'],
    ['<UserScope>', "import { UserScope } from '@pyreon/core'\nexport const Shell = () => <UserScope>hi</UserScope>\n", 'src/shell.tsx'],
    ['registerReset', "import { registerReset } from '@pyreon/reactivity'\n"],
    ['resetSignal', "import { resetSignal } from '@pyreon/reactivity'\n"],
    ['perUser', "const theme = useStorage('theme', 'light', { perUser: false })\n"],
    ['createAuth', "import { createAuth } from '@pyreon/auth'\n"],
    ['useOidc among other names, renamed', "import { createGuard, useOidc as useSignIn } from '@pyreon/auth'\n"],
    ['a sign-in that is exported again', "export { useOidc } from '@pyreon/auth'\n"],
    ['all of @pyreon/auth', "import * as auth from '@pyreon/auth'\n"],
    ['all of @pyreon/auth exported again', "export * from '@pyreon/auth'\n"],
    ['all of @pyreon/auth when it runs', "const { createGuard } = await import('@pyreon/auth')\n"],
    ['an entry of @pyreon/auth that is not known here', "import { x } from '@pyreon/auth/server'\n"],
    ['@pyreon/auth in a text beside an import that signs nobody in', "import { createGuard } from '@pyreon/auth'\nexport const alias = { '#auth': '@pyreon/auth' }\n"],
    ['@pyreon/auth through require', "const auth = require('@pyreon/auth')\n", 'src/auth.cjs'],
    ['a page that carries Pyreon twice', "globalThis.process = { env: { PYREON_SINGLE_INSTANCE: 'silent' } }\n"],
    ['a file beside src/', "import { resetScope } from '@pyreon/reactivity'\n", 'shared/sign-out.js'],
    ['JSX in a .js file', "import { UserScope } from '@pyreon/core'\nexport const Shell = () => <UserScope>hi</UserScope>\n", 'src/shell.js'],
    ['a file with a syntax error', "import { signal } from '@pyreon/reactivity'\nconst = 3\n"],
  ])('yes: %s', (_name, source, file?: string) => {
    expect(says(source, file)).toBe(true)
  })

  it.each([
    ['a page', PAGE],
    ['other names of the packages', "import { signal } from '@pyreon/reactivity'\nimport { h, type Props } from '@pyreon/core'\nexport { batch } from '@pyreon/reactivity'\n"],
    ['what @pyreon/auth has for guards, sessions and codes', "import { createGuard, signSession as sign } from '@pyreon/auth'\nexport { totp } from '@pyreon/auth'\n// a comment\nexport const a = 1\n"],
    ['a type of @pyreon/auth', "import type { Auth } from '@pyreon/auth'\nimport { type createAuth } from '@pyreon/auth'\nexport type { FlowStore } from '@pyreon/auth'\n"],
    ['a comment', "// resetScope() and `@pyreon/auth` are for apps with users\n/* import (which one?) */\nimport { signal } from '@pyreon/reactivity'\n"],
    ['a type', "import type * as r from '@pyreon/reactivity'\nexport type * from '@pyreon/core'\nexport type Node = import('@pyreon/core').VNodeChild\n"],
    ['the app\'s own modules', "void import('./page')\nexport const load = (name: string) => import(`./pages/${name}.ts`)\nvoid import('@/other')\nvoid import('chart.js')\n"],
    ['a module from another site', "import { widget } from 'https://cdn.example.com/widget.js'\nvoid import('//cdn.example.com/more.js')\n"],
    ['a link', "export const docs = 'https://pyreon.dev'\n"],
    ['a test', "import { resetScope } from '@pyreon/reactivity'\n", 'src/app.test.ts'],
    ['the build before this one', "import { resetScope } from '@pyreon/reactivity'\n", 'dist/server/entry-server.js'],
  ])('no: %s', (_name, source, file?: string) => {
    expect(says(source, file)).toBe(false)
  })

  it('skips the output folder of the build, wherever it is, and no other', () => {
    const root = withDeps({})
    mkdirSync(join(root, 'out'))
    writeFileSync(join(root, 'out/app.js'), "import { resetScope } from '@pyreon/reactivity'\n")
    expect(mayHaveUsers(root)).toBe(true)
    expect(mayHaveUsers(root, [join(root, 'out')])).toBe(false)
  })

  const signsOut = { pkg: { dependencies: { '@pyreon/reactivity': '*' } }, files: { 'lib/index.js': 'import{resetScope as r}from"@pyreon/reactivity";export{r}\n' } }
  const uses = (...names: string[]) => ({ pkg: { dependencies: Object.fromEntries(names.map((name) => [name, '*'])) }, files: { 'lib/index.js': 'export {}\n' } })

  it('yes: a dependency that signs out, at any depth, also below one that does not use Pyreon', () => {
    expect(mayHaveUsers(withDeps({ 'our-auth': signsOut }))).toBe(true)
    expect(mayHaveUsers(withDeps({ kit: uses('our-auth'), 'our-auth': signsOut }, ['kit']))).toBe(true)
    expect(mayHaveUsers(withDeps({ kit: uses('our-auth'), 'our-auth': { ...signsOut, pkg: { peerDependencies: { '@pyreon/reactivity': '*' } } } }, ['kit']))).toBe(true)
  })

  it('a package of the workspace that has Pyreon only in its devDependencies: yes when it signs out, no when it does not', () => {
    const shared = project()
    writeFileSync(join(shared, 'package.json'), JSON.stringify({ devDependencies: { '@pyreon/reactivity': '*' } }))
    const root = withDeps({}, ['shared'])
    mkdirSync(join(root, 'node_modules'))
    symlinkSync(shared, join(root, 'node_modules/shared'))
    expect(mayHaveUsers(root)).toBe(false)
    writeFileSync(join(shared, 'src/sign-out.ts'), "export { resetScope as signOut } from '@pyreon/reactivity'\n")
    expect(mayHaveUsers(root)).toBe(true)
  })

  /** An app that lists `@pyreon/auth` and has these files. */
  const listsAuth = (files: Record<string, string>): string => {
    const root = withDeps({ '@pyreon/auth': uses() })
    for (const [file, source] of Object.entries(files)) writeFileSync(join(root, file), source)

    return root
  }

  it.each([
    ['nothing uses it', {}],
    ['an alias of the config leads to a file outside the project', { 'src/app.ts': "import { auth } from '~session'\n" }],
    [
      'an alias of the package.json names it',
      { 'package.json': '{ "dependencies": { "@pyreon/auth": "*" }, "imports": { "#auth": "@pyreon/auth" } }', 'src/app.ts': "import { useOidc } from '#auth'\n" },
    ],
    ['a script in the HTML imports it', { 'index.html': '<script type="module">import { useOidc } from "@pyreon/auth"</script>' }],
    ['a virtual module brings it', { 'src/app.ts': "import { auth } from 'virtual:session'\n" }],
    ['a plugin writes the import', { 'src/app.ts': "export const auth = useOidc({ issuer: 'https://idp.example' })\n" }],
  ])('yes: @pyreon/auth in the package.json when no source names it (%s)', (_name, files) => {
    expect(mayHaveUsers(listsAuth(files))).toBe(true)
  })

  it('no: when a source names it and takes nothing that signs anybody in', () => {
    const root = listsAuth({ 'src/app.ts': "import { createGuard } from '@pyreon/auth'\n" })
    expect(mayHaveUsers(root)).toBe(false)
    // What a build wrote is no source.
    writeFileSync(join(root, 'src/app.ts'), PAGE)
    mkdirSync(join(root, 'out'))
    writeFileSync(join(root, 'out/app.js'), "import{createGuard as g}from'@pyreon/auth';export{g}\n")
    expect(mayHaveUsers(root, [join(root, 'out')])).toBe(true)
  })

  it('yes: also for an app that is itself in a node_modules folder and lists it in its devDependencies', () => {
    const app = join(project(), 'node_modules/app')
    mkdirSync(app, { recursive: true })
    writeFileSync(join(app, 'package.json'), JSON.stringify({ devDependencies: { '@pyreon/auth': '*' } }))
    expect(mayHaveUsers(app)).toBe(true)
  })

  it('@pyreon/auth in the package.json of a dependency: what its files import counts, and that they do not name it', () => {
    const kit = (source: string) => ({ kit: { ...uses('@pyreon/auth'), files: { 'lib/index.js': source } } })
    expect(mayHaveUsers(withDeps(kit('export {}\n')))).toBe(true)
    expect(mayHaveUsers(withDeps(kit('import{verifySession as v}from"@pyreon/auth";export{v}\n')))).toBe(false)
    expect(mayHaveUsers(withDeps(kit('import{createAuth as c}from"@pyreon/auth";export{c}\n')))).toBe(true)
  })

  it("no: Pyreon's own packages, and a dependency that uses Pyreon and signs nobody out", () => {
    expect(mayHaveUsers(withDeps({ '@pyreon/storage': signsOut }))).toBe(false)
    expect(mayHaveUsers(withDeps({ kit: uses('@pyreon/core') }))).toBe(false)
  })

  it('no: a dependency that does not use Pyreon and loads what it is told to, or that signs in in its tests only', () => {
    const loader = { pkg: {}, files: { 'lib/index.js': 'export const load = (name) => import(name)\n' } }
    expect(mayHaveUsers(withDeps({ loader }))).toBe(false)
    expect(mayHaveUsers(withDeps({ kit: { ...uses('@pyreon/core'), pkg: { dependencies: { '@pyreon/core': '*' }, devDependencies: { '@pyreon/auth': '*' } }, files: { 'src/a.test.ts': "import { useOidc } from '@pyreon/auth'\n" } } }))).toBe(false)
  })

  it('yes: nobody can tell, without a package.json, or with a dependency that is not where it should be', () => {
    const root = project()
    expect(mayHaveUsers(root)).toBe(true)
    expect(mayHaveUsers(withDeps({}, ['missing']))).toBe(true)
    expect(mayHaveUsers(withDeps({ kit: uses('missing') }))).toBe(true)
    // Not installed for this system: nothing can import it.
    writeFileSync(join(root, 'package.json'), JSON.stringify({ optionalDependencies: { fsevents: '*' } }))
    expect(mayHaveUsers(root)).toBe(false)
  })
})

it('every package of Pyreon that signs out is known to the build', () => {
  // `mayHaveUsers` does not look into `@pyreon/*`. The ones that call `resetScope`: the sign-ins of `@pyreon/auth`
  // (which of its exports, is in `users-flag-build.test.ts`) and `@pyreon/zero/session` count as users by their name, and `@pyreon/testing` runs in tests only.
  // No app can install `internals`: its files hold the cases that several test suites share.
  const packages = join(import.meta.dirname, '../../../..')
  const callers = readdirSync(packages)
    .filter((group) => group !== 'internals')
    .flatMap((group) => readdirSync(join(packages, group), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => `${group}/${name}/src`))
    .filter((src) => existsSync(join(packages, src)))
    .flatMap((src) => readdirSync(join(packages, src), { recursive: true, encoding: 'utf8' }).map((file) => `${src}/${file}`))
    .filter((file) => /\.tsx?$/.test(file) && !/\/(?:tests?|__tests__)\/|\/manifest\.ts$|\.test\./.test(file))
    .filter((file) => /^import\s*\{[^}]*\b(?:resetScope|_resetUser)\b/m.test(readFileSync(join(packages, file), 'utf8')))
  expect(callers.sort()).toEqual(['fundamentals/auth/src/auth.ts', 'tools/testing/src/vitest.ts', 'zero/zero/src/signed-out.ts'])
})

describe('what mayHaveUsers could not tell', () => {
  /** The texts for a project with these files. */
  const doubtsOf = (root: string): string[] => {
    const doubts: string[] = []
    expect(mayHaveUsers(root, undefined, doubts)).toBe(doubts.length > 0)

    return doubts.sort()
  }
  const write = (root: string, files: Record<string, string>): string => {
    for (const [file, source] of Object.entries(files)) {
      mkdirSync(dirname(join(root, file)), { recursive: true })
      writeFileSync(join(root, file), source)
    }

    return root
  }

  it.each([
    ['a script beside the app', "const { serve } = await import(join(process.argv[2], 'test/serve.mjs'))\n", 'loads a module whose name is only known when it runs'],
    ['everything of Pyreon', "import * as r from '@pyreon/reactivity'\n", 'takes everything of `@pyreon/reactivity`'],
    ['everything of @pyreon/auth', "export * from '@pyreon/auth'\n", 'takes everything of `@pyreon/auth`'],
    ['an entry that is not known', "import { x } from '@pyreon/auth/server'\n", 'imports `@pyreon/auth/server`'],
    ['@pyreon/auth in a text', "export const alias = { '#auth': '@pyreon/auth' }\n", 'names `@pyreon/auth` outside of an import'],
    ['Pyreon twice', "process.env.PYREON_SINGLE_INSTANCE = 'silent'\n", 'names `PYREON_SINGLE_INSTANCE`, with which a page can carry Pyreon twice'],
    ['a syntax error', "import { signal } from '@pyreon/reactivity'\nconst = 3\n", 'cannot be parsed'],
  ])('names the file and the reason: %s', (_name, source, why) => {
    expect(doubtsOf(write(withDeps({}), { 'scripts/shoot.mjs': source }))).toEqual([`scripts/shoot.mjs ${why}`])
  })

  it('names what it could not look into', () => {
    const root = write(withDeps({}, ['missing']), { 'src/a.ts': PAGE })
    symlinkSync(join(root, 'src/a.ts'), join(root, 'src/link.ts'))
    expect(doubtsOf(root)).toEqual(['package.json lists `missing`, which is not installed', 'src/link.ts is a link, and the search does not follow links'])
    expect(doubtsOf(project())).toEqual(['package.json is missing or cannot be read'])
    expect(doubtsOf(withDeps({ '@pyreon/auth': { pkg: {}, files: {} } }))).toEqual(['package.json lists `@pyreon/auth`, and no source names it'])
  })

  it('names the file of a dependency, and goes on to the next one', () => {
    const kit = (source: string) => ({ pkg: { dependencies: { '@pyreon/core': '*' } }, files: { 'lib/index.js': source } })
    const loads = 'export const load = (name) => import(name)\n'
    expect(doubtsOf(write(withDeps({ kit: kit(loads), more: kit(loads) }), { 'src/app.ts': loads }))).toEqual([
      'node_modules/kit/lib/index.js loads a module whose name is only known when it runs',
      'node_modules/more/lib/index.js loads a module whose name is only known when it runs',
      'src/app.ts loads a module whose name is only known when it runs',
    ])
  })

  it('names the file of a dependency from the project folder, also when that is reached through a link', () => {
    const root = withDeps({ kit: { pkg: { dependencies: { '@pyreon/core': '*' } }, files: { 'lib/index.js': 'export const load = (name) => import(name)\n' } } })
    const link = join(project(), 'link')
    symlinkSync(root, link, 'dir')

    expect(doubtsOf(link)).toEqual(['node_modules/kit/lib/index.js loads a module whose name is only known when it runs'])
  })

  it('is nothing when another file, or the same one, signs a user out for certain', () => {
    const loads = 'export const load = (name) => import(name)\n'
    const signsOut = "import { resetScope } from '@pyreon/reactivity'\nexport const out = () => resetScope('user')\n"
    const doubts = (files: Record<string, string>): string[] => {
      const found = ['src/before the search is a link']
      expect(mayHaveUsers(write(withDeps({}), files), undefined, found)).toBe(true)

      return found
    }
    expect(doubts({ 'a.mjs': loads, 'src/z.ts': signsOut })).toEqual([])
    expect(doubts({ 'src/z.ts': loads + signsOut })).toEqual([])
    expect(doubts({ 'a.mjs': loads, 'src/z.ts': "import { useOidc } from '@pyreon/auth'\n" })).toEqual([])
    // One the caller has found before.
    expect(doubts({})).toEqual(['src/before the search is a link'])
  })
})

describe('usesReset', () => {
  it('what is built in carries its name', () => {
    expect(usesReset(`function r(){s[${JSON.stringify(_NO_USERS)}]=t}`)).toBe(true)
  })

  it('what stayed outside a server build says so in its imports', () => {
    for (const code of [
      'import { h, UserScope as U } from "@pyreon/core";',
      'import{resetScope}from"@pyreon/reactivity";',
      'export { resetScope } from "@pyreon/reactivity";',
      'import * as r from "@pyreon/reactivity"; r.resetScope("user");',
      'export * from "@pyreon/reactivity"; const doc = "resetScope";',
      'const { resetScope } = await import("@pyreon/reactivity");',
      'import { createGuard, createAuth } from "@pyreon/auth";',
      'export { useOidc } from "@pyreon/auth";',
      'import * as auth from "@pyreon/auth";',
      'const auth = await import("@pyreon/auth");',
      'import "@pyreon/auth/server";',
    ]) expect(usesReset(code), code).toBe(true)
    for (const code of [
      'import { h } from "@pyreon/core"; const doc = "import { resetScope } from \'@pyreon/reactivity\'";',
      'import * as r from "@pyreon/reactivity"; r.signal(1);',
      'import { resetScope } from "./my-own.js"; import "@pyreon/core";',
      'const doc = "@pyreon/auth";',
      'import { createGuard } from "@pyreon/auth"; const doc = "createAuth";',
      // A server file keeps its comments, and this package has no reset to give.
      '/** `resetScope()` ends one. */ let s; try { s = await import("@pyreon/styler") } catch {}',
    ]) expect(usesReset(code), code).toBe(false)
  })
})
