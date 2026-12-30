/**
 * The name of an island and the registry that finds its loader by that name.
 *
 * The server writes the name into the page and the browser looks it up. So
 * these specs compare the name that an island HAS once the built module runs
 * with the names in the registry. Every way to write the call is a page of
 * one real `vite build`; an island that got no name throws when its page is
 * loaded, and one that the registry misses never becomes interactive.
 *
 * Lib-needing, like `plain-build.test.ts`: `@pyreon/*` comes from `lib/`.
 */
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deriveIslandName } from '@pyreon/compiler'
import { build } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import pyreonPlugin, { type PyreonPluginOptions } from '../index'

const CORE = join(import.meta.dirname, '../../../../core')

const LOADER = "() => import('./Counter')"

/** Each has a derived name, or the name `OWN` that it says itself. */
const FORMS: Record<string, string> = {
  'options without a name': `export const X = island(${LOADER}, { hydrate: 'visible' })`,
  'no options': `export const X = island(${LOADER})`,
  'empty options': `export const X = island(${LOADER}, {})`,
  'a name of its own': `export const X = island(${LOADER}, { name: 'OWN', hydrate: 'idle' })`,
  'a quoted key': `export const X = island(${LOADER}, { 'name': 'OWN' })`,
  'a name in backticks': `export const X = island(${LOADER}, { name: \`OWN\` })`,
  'a name with a type assertion': `export const X = island(${LOADER}, { name: 'OWN' as const })`,
  'a comma behind the loader': `export const X = island(\n  ${LOADER},\n)`,
  'a comma behind the options': `export const X = island(\n  ${LOADER},\n  { hydrate: 'load' },\n)`,
  'a name and a comma behind the options': `export const X = island(\n  ${LOADER},\n  { name: 'OWN' },\n)`,
  'a comment with a name': `export const X = island(${LOADER}, {\n  // name: 'Old'\n  hydrate: 'load',\n})`,
  'a comment with a brace': `export const X = island(${LOADER}, { /* {} */ hydrate: 'load' })`,
  'a long comment': `export const X = island(${LOADER}, {\n  // ${'why it loads late '.repeat(40)}\n  hydrate: 'load',\n})`,
  'a comment before the path': "export const X = island(() => import(/* its chunk */ './Counter'))",
  'a comment before the bracket': `export const X = island /* (late) */ (${LOADER})`,
  'a comment before the call': `export const X = /* @__PURE__ */ island(${LOADER})`,
  'a type argument': `export const X = island<{ n: number }>(${LOADER}, { hydrate: 'load' })`,
  'a type at the variable': `export const X: Named = island(${LOADER})\ninterface Named { name: string }`,
  'a loader with a type assertion': `export const X = island(${LOADER} as Promise<never>)`,
  'options with a type assertion': `export const X = island(${LOADER}, { hydrate: 'load' } as const)`,
  'an assertion around the call': `export const X = (island(${LOADER}) satisfies object)`,
  'an async loader': "export const X = island(async () => await import('./Counter'))",
  'a loader with a body': "export const X = island(() => {\n  return import('./Counter')\n})",
  'a function as the loader': "export const X = island(function () { return import('./Counter') })",
  'a second variable in the statement': `export const n = 1, X = island(${LOADER})`,
  'another name for the function': `import { island as isle } from '@pyreon/server/client'\nexport const X = isle(${LOADER})`,
  'options from another object': `const late = { hydrate: 'idle' } as const\nexport const X = island(${LOADER}, { ...late })`,
}

/** These have a name when they run, and the registry cannot or must not know them. */
const LEFT_OUT: Record<string, string> = {
  'an island that never hydrates': `export const X = island(${LOADER}, { hydrate: 'never' })`,
  'one that never does, with a type assertion': `export const X = island(${LOADER}, { hydrate: 'never' as const })`,
  'a loader that does more than import': "export const X = island(() => import('./Counter').then((m) => m.default))",
  'a loader in a variable': `const load = ${LOADER}\nexport const X = island(load, { hydrate: 'load' })`,
  'a name in a variable': `const NAME = 'OWN'\nexport const X = island(${LOADER}, { name: NAME })`,
  'a name in a variable called name': `const name = 'OWN'\nexport const X = island(${LOADER}, { name })`,
}

interface Page {
  X: { name: string }
}

interface Registry {
  __pyreonIslandRegistry: Record<string, () => Promise<{ default: { id: string } }>>
}

// The temporary folder may be a link (macOS), and only one test is about links.
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-island-calls-')))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** An app with a component to load and a module that hands on the registry. */
function createApp(name: string) {
  const root = join(dir, name)
  const write = (file: string, code: string): void => {
    writeFileSync(join(root, 'src', file), code)
  }
  mkdirSync(join(root, 'src'), { recursive: true })
  write('Counter.ts', "const Counter = () => null\nCounter.id = 'the counter'\nexport default Counter\n")
  write('registry.ts', "export * from 'virtual:pyreon/islands-registry'\n")

  return {
    root,
    write,
    load: <T>(file: string): T =>
      createRequire(import.meta.url)(join(root, 'out', `${file}.cjs`)) as T,
  }
}

/** Build files of `src/` as entries of their own, next to the registry. Returns the warnings. */
async function buildApp(root: string, files: readonly string[]): Promise<string[]> {
  const entries = ['registry.ts', ...files].map((f) => [f.split('.')[0], join(root, 'src', f)])
  const warnings: string[] = []
  await build({
    root,
    configFile: false,
    logLevel: 'silent',
    resolve: {
      alias: [
        { find: /^@pyreon\/([a-z-]+)$/, replacement: join(CORE, '$1/lib/index.js') },
        { find: /^@pyreon\/([a-z-]+)\/([a-z-]+)$/, replacement: join(CORE, '$1/lib/$2.js') },
      ],
    },
    plugins: [pyreonPlugin()],
    build: {
      outDir: join(root, 'out'),
      minify: false,
      lib: {
        entry: Object.fromEntries(entries),
        formats: ['cjs'],
        fileName: (_, name) => `${name}.cjs`,
      },
      rolldownOptions: { onwarn: ({ message }) => void warnings.push(message) },
    },
  })

  return warnings
}

describe.each(['ts', 'tsx'])('the name of an island in a .%s file', (ext) => {
  const { root, write, load } = createApp(ext)
  const files = new Map<string, { file: string; own: string }>()
  let warnings: string[] = []

  beforeAll(async () => {
    for (const [i, [form, code]] of Object.entries({ ...FORMS, ...LEFT_OUT }).entries()) {
      const entry = { file: `form${i}`, own: `Own${i}` }
      files.set(form, entry)
      write(
        `${entry.file}.${ext}`,
        `import { island } from '@pyreon/server/client'\n${code.replace('OWN', entry.own)}\n`,
      )
    }
    warnings = await buildApp(root, [...files.values()].map(({ file }) => `${file}.${ext}`))
  }, 60_000)

  it.each(Object.keys(FORMS))('is the one in the registry, with %s', async (form) => {
    const { file, own } = files.get(form)!
    const { X } = load<Page>(file)
    const isOwn = FORMS[form]!.includes('OWN')
    expect(X.name).toBe(isOwn ? own : deriveIslandName('X', `src/${file}.${ext}`))
    const { __pyreonIslandRegistry: registry } = load<Registry>('registry')
    expect(Object.keys(registry)).toContain(X.name)
    const loaded = await registry[X.name]!()
    expect(loaded.default.id).toBe('the counter')
  })

  it.each(Object.keys(LEFT_OUT))('is there without an entry, for %s', (form) => {
    const { file, own } = files.get(form)!
    const { X } = load<Page>(file)
    const isOwn = LEFT_OUT[form]!.includes('OWN')
    const derived = deriveIslandName('X', `src/${file}.${ext}`)
    expect(X.name).toBe(isOwn ? own : derived)
    const names = Object.keys(load<Registry>('registry').__pyreonIslandRegistry)
    expect(names).not.toContain(X.name)
    expect(names).not.toContain(derived)
  })

  it('is told to the developer when the registry has no loader for it', () => {
    const told = warnings.filter((w) => w.includes('The islands registry has no loader'))
    const expected = ['a loader that does more than import', 'a loader in a variable'].map((form) => {
      const { file } = files.get(form)!

      return `"${deriveIslandName('X', `src/${file}.${ext}`)}" (src/${file}.${ext})`
    })
    expect(told).toHaveLength(expected.length)
    for (const island of expected) {
      expect(told).toContainEqual(expect.stringContaining(island))
    }
  })
})

// Vite gives a module the path that a link leads to, so the files that are
// read before the build have to go by that path as well.
describe('an app that is reached through a link', () => {
  const ISLAND = `import { island } from '@pyreon/server/client'\n${FORMS['no options']}\n`
  const STORE = "import { signal } from '@pyreon/reactivity'\nexport const count = signal(7)\n"
  const page = (store: string): string =>
    `import { count } from '${store}'\nexport { count }\nconst Row = () => null\nexport const page = () => <Row value={count} />\n`

  /** The island is found, and so is the signal: a component gets its value, not the signal. */
  function expectBoth({ load }: ReturnType<typeof createApp>): void {
    const { X } = load<Page>('islands')
    expect(Object.keys(load<Registry>('registry').__pyreonIslandRegistry)).toEqual([X.name])
    const { page, count } = load<{ page: () => { props: { value: unknown } }; count: unknown }>('page')
    expect(typeof count).toBe('function')
    expect(page().props.value).not.toBe(count)
  }

  // Workspaces of Bun and pnpm link each package into `node_modules`.
  it('whose root is a link in node_modules', async () => {
    const app = createApp('apps/web')
    app.write('islands.tsx', ISLAND)
    app.write('store.ts', STORE)
    app.write('page.tsx', page('./store'))
    mkdirSync(join(dir, 'node_modules'))
    symlinkSync(app.root, join(dir, 'node_modules/web'))
    await buildApp(join(dir, 'node_modules/web'), ['islands.tsx', 'page.tsx'])
    expectBoth(app)
  })

  it('with a folder of its source elsewhere', async () => {
    const shared = createApp('packages/shared')
    shared.write('islands.tsx', ISLAND)
    shared.write('store.ts', STORE)
    // Leads back into itself, as `node_modules` of a workspace may do.
    symlinkSync(join(shared.root, 'src'), join(shared.root, 'src/again'))
    const app = createApp('apps/shop')
    symlinkSync(join(shared.root, 'src'), join(app.root, 'src/shared'))
    app.write('page.tsx', page('./shared/store'))
    app.write('islands.ts', "export * from './shared/islands'\n")
    await buildApp(app.root, ['islands.ts', 'page.tsx'])
    expectBoth(app)
  })
})

type Transform = (
  this: { warn: () => void; resolve: () => Promise<{ id: string } | null> },
  code: string,
  id: string,
) => Promise<{ code: string } | undefined>

/** The plugin of a build that transforms the modules in the order they are given. */
function createPlugin(options?: PyreonPluginOptions, resolved: string | null = null) {
  const plugin = pyreonPlugin(options)
  const config = plugin.config as unknown as (user: object, env: object) => void
  config({ root: '/app' }, { command: 'build' })
  const hook = plugin.transform as unknown as Transform
  const resolve = async () => (resolved === null ? null : { id: resolved })

  return {
    transform: async (code: string, file: string): Promise<string | undefined> =>
      (await hook.call({ warn() {}, resolve }, code, `/app/src/${file}`))?.code,
    registry: (): string =>
      (plugin.load as unknown as (id: string) => string)('\0pyreon/islands-registry'),
  }
}

/** The transformed module, or `undefined` when the plugin left it alone. */
const transform = (code: string, file = 'islands.ts', options?: PyreonPluginOptions) =>
  createPlugin(options).transform(code, file)

describe.each(['ts', 'tsx'])('what a module made from a .%s file does to the file', (ext) => {
  const CODE = `import { island } from '@pyreon/server/client'
import { signal } from '@pyreon/reactivity'
export const count = signal(7)
export const X = island(${LOADER}, { name: 'Shown' })
`
  const PAGE = `import { count } from './store'\nexport const page = () => <Row value={count} />`

  // `store.ts?raw` exports the text of the file, `?url` an address.
  it.each(['?raw', '?url', '?worker', '?v=1&raw'])('%s takes no island and no signal', async (query) => {
    const { transform, registry } = createPlugin({}, `/app/src/store.${ext}`)
    await transform(CODE, `store.${ext}`)
    await transform('export default "text"', `store.${ext}${query}`)
    expect(registry()).toContain('"Shown"')
    expect(await transform(PAGE, 'page.tsx')).toContain('count()')
  })

  it.each(['?v=1a2b', '?t=1700000000000', '?t=17&v=1a'])('%s is a new version of it', async (query) => {
    const { transform, registry } = createPlugin({}, `/app/src/store.${ext}`)
    await transform(CODE, `store.${ext}`)
    await transform(
      CODE.replace('Shown', 'Edited').replace('signal(7)', '() => 7'),
      `store.${ext}${query}`,
    )
    expect(registry()).toContain('"Edited"')
    expect(registry()).not.toContain('"Shown"')
    expect(await transform(PAGE, 'page.tsx')).not.toContain('count()')
  })
})

describe('what is no island call is left alone', () => {
  it.each([
    ['a function of the app with that name', 'const island = (n) => n + 1\nexport const X = island(5)'],
    ['a call in a template literal', `export const text = \`const X = island(${LOADER})\``],
    ['a call in a string', `export const text = "const X = island(${LOADER})"`],
    ['a call in a comment', `// const X = island(${LOADER})\nexport const n = 1`],
    ['a method', `export const X = map.island(${LOADER})`],
    ['a call without a variable', `register(island(${LOADER}))`],
    ['a module that does not parse', `export const X = island(${LOADER})\nconst = 1`],
  ])('%s', async (_, code) => {
    expect(await transform(code)).toBeUndefined()
  })

  it('an island while the option is off', async () => {
    const code = `export const X = island(${LOADER})`
    expect(await transform(code, 'islands.ts', { islands: false })).toBeUndefined()
    expect(await transform(code)).toContain('name: "X$')
  })
})

describe('an island is named whatever else happens to its module', () => {
  const CALL = `const X = island(${LOADER})`

  it('in an app on a compat layer', async () => {
    const out = await transform(
      `${CALL}\nexport const A = () => <p className="a"><X /></p>`,
      'page.tsx',
      { compat: 'react' },
    )
    expect(out).toContain('name: "X$')
    expect(out).toContain('<p class="a">')
  })

  it.each([
    ['optimizeValidators', '@pyreon/validate/mini'],
    ['compileValidators', 'Name._attachCompiledVerdict('],
  ])('next to a schema, with %s', async (option, rewritten) => {
    const schema = "import { s } from '@pyreon/validate'\nexport const Name = s.string().min(1)"
    const out = await transform(`${schema}\n${CALL}`, 'islands.ts', { [option]: true })
    expect(out).toContain('name: "X$')
    expect(out).toContain(rewritten)
  })
})
