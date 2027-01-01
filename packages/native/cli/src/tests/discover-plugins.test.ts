import { spawnSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCompiler } from '@pyreon/native-compiler'
import {
  collectImportSpecifiers,
  discoverPlugins,
  isActivated,
  listPluginPackages,
} from '../discover-plugins'
import { explainReport, pluginsReport } from '../plugin-commands'
import { mainWithPlugins, resolveAppDir } from '../cli'

const BIN = resolve(dirname(fileURLToPath(import.meta.url)), '../../bin/pyreon-native.js')
const SRC_ENTRY = resolve(dirname(fileURLToPath(import.meta.url)), '../cli.ts')
const MARKERS = '__pyreonDiscoverMarkers'
const g = globalThis as unknown as Record<string, string[] | undefined>

const BADGE_SOURCE =
  "import { Badge } from '@acme/badge'\nexport function Example() { return <ReleaseBadge /> }"
const pluginModule = (name: string, body = '') => `
(globalThis.${MARKERS} ??= []).push(${JSON.stringify(name)})
export default { name: ${JSON.stringify(name)}, apiVersion: 2, ${body} }`
const BADGE_BODY = `transformIR(module) {
  for (const c of module.components)
    if (c.returnExpr.kind === 'jsx-element' && c.returnExpr.tag === 'ReleaseBadge')
      c.returnExpr = { kind: 'jsx-element', tag: 'Text', attrs: [], children: [{ kind: 'text', value: 'From package plugin' }] }
}`

let root: string
let app: string
function addPackage(
  name: string,
  manifest: Record<string, unknown>,
  plugin?: string,
  file = 'native/plugin.mjs',
) {
  const dir = join(app, 'node_modules', ...name.split('/'))
  mkdirSync(join(dir, 'native'), { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version: '1.2.3', ...manifest }))
  if (plugin !== undefined) writeFileSync(join(dir, file), plugin)
}
function setApp(deps: string[], source: string) {
  writeFileSync(
    join(app, 'package.json'),
    JSON.stringify({ name: 'app', dependencies: Object.fromEntries(deps.map((d) => [d, '1'])) }),
  )
  mkdirSync(join(app, 'src'), { recursive: true })
  writeFileSync(join(app, 'src', 'Example.tsx'), source)
}
const declares = (extra: Record<string, unknown> = {}) => ({
  pyreon: { native: { plugin: 'native/plugin.mjs', ...extra } },
})

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'pyreon-native-discover-')))
  app = join(root, 'app')
  mkdirSync(app)
  g[MARKERS] = []
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  vi.restoreAllMocks()
})

describe('listPluginPackages', () => {
  it('follows installed runtime and peer dependencies without traversing dependency development tools', async () => {
    addPackage('@acme/host', {
      dependencies: { '@acme/runtime': '1' },
      peerDependencies: { '@acme/peer': '1', '@acme/absent': '1' },
      devDependencies: { '@acme/dev-only': '1' },
    })
    addPackage('@acme/runtime', {
      ...declares(), dependencies: { '@acme/host': '1' },
    }, pluginModule('runtime'))
    addPackage('@acme/peer', declares(), pluginModule('peer'))
    addPackage('@acme/dev-only', declares(), pluginModule('dev-only'))
    setApp(['@acme/host'], "import '@acme/peer'")
    expect(listPluginPackages(app).map((p) => p.package)).toEqual(['@acme/runtime', '@acme/peer'])
    expect((await discoverPlugins(app, join(app, 'src'))).map((p) => p.plugin.name)).toEqual(['peer'])
    expect(g[MARKERS]).toEqual(['peer'])
  })

  it('resolves nested physical peers and loads a provider only once through repeated symlinks', async () => {
    const installed = join(root, 'installed', 'node_modules', '@acme')
    const host = join(installed, 'host')
    const peer = join(installed, 'peer')
    mkdirSync(host, { recursive: true })
    mkdirSync(join(peer, 'native'), { recursive: true })
    writeFileSync(join(host, 'package.json'), JSON.stringify({
      name: '@acme/host', peerDependencies: { '@acme/peer': '1' },
    }))
    writeFileSync(join(peer, 'package.json'), JSON.stringify({
      name: '@acme/peer', ...declares(), dependencies: { '@acme/host': '1' },
    }))
    writeFileSync(join(peer, 'native/plugin.mjs'), pluginModule('peer'))
    const nm = join(app, 'node_modules', '@acme')
    mkdirSync(nm, { recursive: true })
    symlinkSync(host, join(nm, 'host'), 'dir')
    setApp(['@acme/host'], "import '@acme/peer'")
    expect(listPluginPackages(app).map((p) => p.packageDir)).toEqual([peer])
    symlinkSync(peer, join(nm, 'peer'), 'dir')
    setApp(['@acme/host', '@acme/peer'], "import '@acme/peer'")
    expect(listPluginPackages(app).map((p) => p.packageDir)).toEqual([peer])
    expect((await discoverPlugins(app, join(app, 'src'))).map((p) => p.plugin.name)).toEqual(['peer'])
    expect(g[MARKERS]).toEqual(['peer'])
  })

  it('includes installed optional dependencies and application development dependencies', () => {
    addPackage('@acme/optional', declares(), pluginModule('optional'))
    addPackage('@acme/tool', declares(), pluginModule('tool'))
    setApp([], 'export const value = 1')
    writeFileSync(join(app, 'package.json'), JSON.stringify({
      name: 'app', optionalDependencies: { '@acme/optional': '1', '@acme/missing': '1' },
      devDependencies: { '@acme/tool': '1' },
    }))
    expect(listPluginPackages(app).map((p) => p.package)).toEqual(['@acme/optional', '@acme/tool'])
  })

  it('lists only dependencies that declare a plugin; modules default to the package name', () => {
    addPackage('@acme/badge', declares(), pluginModule('badge'))
    addPackage('@acme/plain', {})
    addPackage(
      '@acme/multi',
      declares({ modules: ['@acme/multi', 'multi-extras'] }),
      pluginModule('multi'),
    )
    setApp(['@acme/badge', '@acme/plain', '@acme/multi', '@acme/absent'], BADGE_SOURCE)
    const found = listPluginPackages(app)
    expect(found.map((p) => [p.package, p.version, p.modules])).toEqual([
      ['@acme/badge', '1.2.3', ['@acme/badge']],
      ['@acme/multi', '1.2.3', ['@acme/multi', 'multi-extras']],
    ])
    expect(found[0]!.file).toBe(join(app, 'node_modules', '@acme', 'badge', 'native', 'plugin.mjs'))
  })

  it('resolves a hoisted dependency from a parent node_modules', () => {
    const hoisted = join(root, 'node_modules', '@acme', 'badge')
    mkdirSync(join(hoisted, 'native'), { recursive: true })
    writeFileSync(
      join(hoisted, 'package.json'),
      JSON.stringify({ name: '@acme/badge', ...declares() }),
    )
    setApp(['@acme/badge'], BADGE_SOURCE)
    expect(listPluginPackages(app).map((p) => p.package)).toEqual(['@acme/badge'])
  })
})

describe('import scanning', () => {
  it('reads every import form', () => {
    const found = collectImportSpecifiers(
      `import a from 'one'; import 'two'; export * from "three"; const x = await import('four'); require('five')`,
    )
    expect([...found].sort()).toEqual(['five', 'four', 'one', 'three', 'two'])
  })

  it('matches the module exactly or as a subpath, never as a longer name', () => {
    expect(isActivated(['@acme/a'], new Set(['@acme/a/sub']))).toBe(true)
    expect(isActivated(['@acme/a'], new Set(['@acme/a']))).toBe(true)
    expect(isActivated(['@acme/a'], new Set(['@acme/ab']))).toBe(false)
  })
})

describe('lazy activation', () => {
  it('does NOT load a plugin whose module the source never imports', async () => {
    addPackage('@acme/badge', declares(), pluginModule('badge'))
    setApp(['@acme/badge'], 'export function Example() { return <Text>hi</Text> }')
    expect(await discoverPlugins(app, join(app, 'src'))).toEqual([])
    expect(g[MARKERS]).toEqual([])
  })

  it('loads it when the source imports the package (or a subpath of it)', async () => {
    addPackage('@acme/badge', declares(), pluginModule('badge'))
    setApp(
      ['@acme/badge'],
      "import '@acme/badge/extra'\nexport function Example() { return <Text>hi</Text> }",
    )
    const found = await discoverPlugins(app, join(app, 'src'))
    expect(found.map((f) => f.plugin.name)).toEqual(['badge'])
    expect(g[MARKERS]).toEqual(['badge'])
  })

  it('without a source (a listing) loads every declared plugin', async () => {
    addPackage('@acme/badge', declares(), pluginModule('badge'))
    setApp(['@acme/badge'], 'export function Example() { return <Text>hi</Text> }')
    expect((await discoverPlugins(app)).length).toBe(1)
  })
})

describe('plugin validation errors name the package and file', () => {
  it.each([
    ['a missing file', undefined, /does not exist/],
    ['a module that throws', 'throw new Error("boom")', /failed to load: boom/],
    ['no default export', 'export const x = 1', /must be an object/],
    [
      'an unsupported apiVersion',
      'export default { name: "p", apiVersion: 9 }',
      /requires API 9; this compiler supports API 2/,
    ],
    [
      'bad services',
      'export default { name: "p", apiVersion: 2, services: [] }',
      /services must be an object/,
    ],
  ])('%s', async (_label, body, message) => {
    addPackage('@acme/bad', declares(), body)
    setApp(['@acme/bad'], "import '@acme/bad'")
    const run = discoverPlugins(app, join(app, 'src'))
    await expect(run).rejects.toThrow(/package "@acme\/bad" \(.*plugin\.mjs\)/)
    await expect(run).rejects.toThrow(message)
  })
})

describe('conflicts', () => {
  const claim = (name: string) =>
    pluginModule(
      name,
      `services: { useThing: { swift: 'PyreonThing()', kotlin: ['val {id} = remember { PyreonThing() }'] } }`,
    )

  it('two packages claiming one hook is a load-time error naming both owners', async () => {
    addPackage('@acme/one', declares(), claim('one'))
    addPackage('@acme/two', declares(), claim('two'))
    setApp(['@acme/one', '@acme/two'], "import '@acme/one'\nimport '@acme/two'")
    const found = await discoverPlugins(app, join(app, 'src'))
    expect(() => createCompiler({ discovered: found.map((f) => f.plugin) })).toThrow(
      /hook "useThing" is claimed by both "one" and "two"/,
    )
    const report = await pluginsReport(app, false)
    expect(report.exitCode).toBe(2)
    expect(report.lines.join('\n')).toContain('claimed by both "one" and "two"')
  })
})

describe('resolveAppDir', () => {
  it('prefers --app, then the package containing the source or file, then the working directory', () => {
    setApp([], 'export const x = 1')
    mkdirSync(join(app, 'src', 'deep'), { recursive: true })
    expect(resolveAppDir({ app: '/elsewhere' })).toBe('/elsewhere')
    expect(resolveAppDir({ source: join(app, 'src') })).toBe(app)
    expect(resolveAppDir({ source: join(app, 'src', 'deep') })).toBe(app)
    expect(resolveAppDir({ file: join(app, 'src', 'Example.tsx') })).toBe(app)
    expect(resolveAppDir({ source: join(app, 'src', 'not-created-yet') })).toBe(app)
    expect(resolveAppDir({})).toBe(process.cwd())
    // A source with no package.json above it falls back to the working directory.
    expect(resolveAppDir({ source: '/' })).toBe(process.cwd())
  })
})

describe('mainWithPlugins discovery', () => {
  const build = (...extra: string[]) =>
    mainWithPlugins([
      'build',
      '--target=ios',
      `--source=${join(app, 'src')}`,
      `--out=${join(root, 'out')}`,
      `--app=${app}`,
      ...extra,
    ])
  const emitted = () => readFileSync(join(root, 'out', 'Example.swift'), 'utf8')

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    addPackage('@acme/badge', declares(), pluginModule('badge', BADGE_BODY))
    setApp(['@acme/badge'], BADGE_SOURCE)
  })

  it('applies a discovered plugin to build', async () => {
    expect(await build()).toBe(0)
    expect(emitted()).toContain('From package plugin')
  })

  it('defaults the app to the package containing --source, not the working directory', async () => {
    // No --app and a cwd that is nowhere near the app: how a monorepo builds `examples/<app>/src` from its root.
    expect(
      await mainWithPlugins([
        'build',
        '--target=ios',
        `--source=${join(app, 'src')}`,
        `--out=${join(root, 'out')}`,
      ]),
    ).toBe(0)
    expect(emitted()).toContain('From package plugin')
  })

  it('--no-plugins skips discovery entirely (and never loads the module)', async () => {
    g[MARKERS] = []
    const code = await build('--no-plugins')
    expect(g[MARKERS]).toEqual([])
    expect(code === 0 ? emitted() : '').not.toContain('From package plugin')
  })

  it('applies to check too, and a source that never imports the package is left alone', async () => {
    writeFileSync(
      join(app, 'src', 'Example.tsx'),
      'export function Example() { return <ReleaseBadge /> }',
    )
    g[MARKERS] = []
    await build()
    expect(g[MARKERS]).toEqual([])
  })
})

describe('plugins and explain reports', () => {
  it('lists the registry owners and discovered plugins', async () => {
    addPackage(
      '@acme/badge',
      declares(),
      pluginModule(
        'badge',
        "services: { useBadge: { swift: 'PyreonBadge()', kotlin: ['val {id} = remember { PyreonBadge() }'] } }",
      ),
    )
    addPackage(
      '@pyreon/hooks',
      declares({ modules: ['@pyreon/hooks'] }),
      pluginModule(
        '@pyreon/hooks',
        "services: { useShare: { legacyKind: 'share', swift: 'PyreonShare()', kotlin: ['val {id}Ctx = LocalContext.current', 'val {id} = remember { PyreonShare({id}Ctx) }'] } }",
      ),
    )
    setApp(['@acme/badge', '@pyreon/hooks'], "import '@acme/badge'")
    const { lines, exitCode } = await pluginsReport(app, false)
    expect(exitCode).toBe(0)
    // Library knowledge arrives with the library's own plugin, never from the compiler.
    expect(lines).not.toContain('  @pyreon/charts')
    expect(lines).toContain('  useShare  @pyreon/hooks')
    expect(lines).toContain('  useBadge  badge')
    expect(lines).toContain('parse refinements (0):')
    expect(lines).toContain('  badge  @acme/badge@1.2.3  services: useBadge')
  })

  it('--verify fails on a service whose type the package does not ship, and passes when it does', async () => {
    const services =
      "services: { useBadge: { swift: 'PyreonBadge()', kotlin: ['val {id} = remember { PyreonBadge() }'] } }"
    addPackage('@acme/badge', declares(), pluginModule('badge', services))
    setApp(['@acme/badge'], "import '@acme/badge'")
    const dir = join(app, 'node_modules', '@acme', 'badge', 'native')
    mkdirSync(join(dir, 'swift'), { recursive: true })
    mkdirSync(join(dir, 'kotlin'), { recursive: true })
    writeFileSync(join(dir, 'swift', 'Other.swift'), 'final class PyreonOther {}')
    writeFileSync(join(dir, 'kotlin', 'Other.kt'), 'class PyreonOther')
    const bad = await pluginsReport(app, true)
    expect(bad.exitCode).toBe(2)
    expect(bad.lines.join('\n')).toContain('Swift type `PyreonBadge` is not declared')
    writeFileSync(join(dir, 'swift', 'Badge.swift'), 'final class PyreonBadge {}')
    writeFileSync(join(dir, 'kotlin', 'Badge.kt'), 'class PyreonBadge')
    const good = await pluginsReport(app, true)
    expect(good.exitCode).toBe(0)
    expect(good.lines.join('\n')).toContain('verify: every service type is declared')
  })

  it('explain prints hook, owner and the emitted declaration for both targets', () => {
    const hooks = {
      name: '@pyreon/hooks',
      apiVersion: 2 as const,
      modules: ['@pyreon/hooks'],
      services: {
        useShare: {
          legacyKind: 'share',
          swift: 'PyreonShare()',
          kotlin: [
            'val {id}Ctx = LocalContext.current',
            'val {id} = remember { PyreonShare({id}Ctx) }',
          ],
        },
      },
    }
    const source =
      "import { useShare } from '@pyreon/hooks'\nexport function A() { const share = useShare(); return <Button onClick={() => share.text('hi')}>x</Button> }"
    const { lines, exitCode } = explainReport(
      source,
      join(app, 'A.tsx'),
      createCompiler({ plugins: [hooks] }),
      app,
    )
    expect(exitCode).toBe(0)
    const text = lines.join('\n')
    expect(text).toContain('share = useShare()  [owner: @pyreon/hooks]')
    expect(text).toContain('swift:  @State private var share = PyreonShare()  (emitted)')
    expect(text).toContain('val share = remember { PyreonShare(shareCtx) }  (emitted)')
  })
})

describe("a package-owned '@pyreon/hooks' plugin lowers the library's hooks", () => {
  const SHARE_SOURCE =
    "import { useShare } from '@pyreon/hooks'\nexport function Example() { const share = useShare(); return <Button onClick={() => share.text('hi')}>x</Button> }"
  // ONE hook with its own Swift container: the emitted text comes from the discovered plugin, and a hook it does not
  // declare (useOnline, …) is not lowered at all — the compiler carries no table of its own.
  const REPLACEMENT = pluginModule(
    '@pyreon/hooks',
    "services: { useShare: { legacyKind: 'share', swift: 'NewerShare()', kotlin: ['val {id} = remember { NewerShare() }'] } }",
  )
  const build = (...extra: string[]) =>
    mainWithPlugins([
      'build',
      '--target=ios',
      `--source=${join(app, 'src')}`,
      `--out=${join(root, 'out')}`,
      `--app=${app}`,
      ...extra,
    ])
  const emitted = () => readFileSync(join(root, 'out', 'Example.swift'), 'utf8')

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    addPackage('@pyreon/hooks', declares({ modules: ['@pyreon/hooks'] }), REPLACEMENT)
    setApp(['@pyreon/hooks'], SHARE_SOURCE)
  })

  it('loads without a duplicate-owner error and the emitted text comes from the discovered plugin', async () => {
    expect(await build()).toBe(0)
    expect(emitted()).toContain('@State private var share = NewerShare()')
    expect(emitted()).not.toContain('PyreonShare()')
  })

  it("--no-plugins lowers nothing: the hook is not the compiler's to know", async () => {
    expect(await build('--no-plugins')).toBe(0)
    expect(emitted()).not.toContain('PyreonShare()')
    expect(emitted()).not.toContain('NewerShare()')
  })

  it('the registry attributes the hook to the single owner', async () => {
    const found = await discoverPlugins(app, join(app, 'src'))
    const compiler = createCompiler({ discovered: found.map((f) => f.plugin) })
    expect(compiler.services.get('useShare')?.owner).toBe('@pyreon/hooks')
    expect(compiler.services.get('useShare')?.descriptor.swift).toBe('NewerShare()')
    expect(compiler.services.has('useOnline')).toBe(false)
    const report = await pluginsReport(app, false)
    expect(report.exitCode).toBe(0)
    expect(report.lines.join('\n')).not.toContain('claimed by both')
  })
})

describe('a plugin package that fails to load is a hard error — nothing ships inside the compiler to fall back to', () => {
  it.each([
    ['a missing file', undefined, /does not exist/],
    ['a module that throws', 'throw new Error("boom")', /failed to load: boom/],
  ])(
    '%s fails naming the package and file, for the hooks package and any other',
    async (_label, body, message) => {
      for (const pkg of ['@pyreon/hooks', '@acme/kit']) {
        addPackage(pkg, declares({ modules: [pkg] }), body)
        setApp([pkg], `import { x } from '${pkg}'\nexport function A() { return null }`)
        await expect(discoverPlugins(app, join(app, 'src'))).rejects.toThrow(message)
      }
    },
  )
})

describe('explain with a plugin-supplied service and element', () => {
  const plugin = {
    name: '@acme/kit',
    apiVersion: 2 as const,
    modules: ['@acme/kit'],
    services: {
      useGadget: { swift: 'AcmeGadget()', kotlin: ['val {id} = remember { AcmeGadget() }'] },
    },
    elements: [
      {
        module: '@acme/ui',
        tags: ['Banner'],
        emit: { swift: () => 'AcmeBanner()', kotlin: () => 'AcmeBanner()' },
      },
    ],
  }
  const source = `import { useGadget } from '@acme/kit'
import { Banner } from '@acme/ui'
export function A() { const gadget = useGadget(); return <Button onClick={() => gadget.go()}><Banner /></Button> }`

  it('lowers the plugin hook and attributes it, and the element, to the plugin', () => {
    const { lines, exitCode } = explainReport(
      source,
      join(app, 'A.tsx'),
      createCompiler({ plugins: [plugin] }),
      app,
    )
    expect(exitCode).toBe(0)
    const text = lines.join('\n')
    expect(text).toContain('gadget = useGadget()  [owner: @acme/kit]')
    expect(text).toContain('swift:  @State private var gadget = AcmeGadget()  (emitted)')
    expect(text).toContain('val gadget = remember { AcmeGadget() }  (emitted)')
    expect(text).toContain('<Banner> from @acme/ui  [element lowering, owner: @acme/kit]')
    expect(text).not.toContain('registered but was not lowered')
  })

  it('still flags a registered hook the parser really did not lower (a genuine failure)', () => {
    const inline = `import { useShare } from '@pyreon/hooks'
export function A() { return <Button onClick={() => useShare().text('hi')}>x</Button> }`
    const hooks = {
      name: '@pyreon/hooks',
      apiVersion: 2 as const,
      modules: ['@pyreon/hooks'],
      services: {
        useShare: {
          legacyKind: 'share',
          swift: 'PyreonShare()',
          kotlin: ['val {id} = remember { PyreonShare() }'],
        },
      },
    }
    const { lines } = explainReport(
      inline,
      join(app, 'A.tsx'),
      createCompiler({ plugins: [hooks] }),
      app,
    )
    expect(lines.join('\n')).toContain(
      'useShare() is registered but was not lowered as a service declaration in this file',
    )
  })

  it('the plugins listing shows element lowerings with their owners (only the compiler-less app has none)', async () => {
    expect((await pluginsReport(app, false)).lines).toContain('element lowerings (0):')
    addPackage(
      '@acme/grid',
      declares(),
      pluginModule(
        '@acme/grid',
        "elements: [{ module: '@acme/grid', tags: ['Container', 'Row', 'Col'], retag: (el) => el }]",
      ),
    )
    setApp(['@acme/grid'], "import '@acme/grid'")
    const { lines } = await pluginsReport(app, false)
    expect(lines).toContain('  @acme/grid  Container, Row, Col  @acme/grid')
  })
})

describe('code-shaped plugins (calls + decls)', () => {
  const TOY_BODY = `modules: ['@acme/toy'],
  calls: { createToy: (_call, ctx) => ({ type: 'toy', payload: { label: ctx.stringLiteralArg(0) ?? 'none' } }) },
  decls: { toy: {
    swift: (d, ctx) => 'let ' + ctx.ident(d.name) + ' = Toy(' + ctx.stringLiteral(d.payload.label) + ')',
    kotlin: (d, ctx) => 'val ' + ctx.ident(d.name) + ' = Toy(' + ctx.stringLiteral(d.payload.label) + ')',
  } }`
  const TOY_SOURCE = `import { createToy } from '@acme/toy'
export function Example() { const t = createToy('hi'); return <Text>{t.label}</Text> }`

  it('the compiler alone recognizes no calls', async () => {
    const { lines } = await pluginsReport(app, false)
    expect(lines).toContain('call recognizers (0):')
  })

  it('a discovered package plugin lowers its call and is listed and explained by owner', async () => {
    addPackage('@acme/toy', declares(), pluginModule('@acme/toy', TOY_BODY))
    setApp(['@acme/toy'], TOY_SOURCE)
    const listing = await pluginsReport(app, false)
    expect(listing.lines).toContain('  createToy  @acme/toy  decls: toy')
    expect(listing.lines.join('\n')).toContain('calls: createToy')
    const found = await discoverPlugins(app, join(app, 'src'))
    const compiler = createCompiler({ discovered: found.map((d) => d.plugin) })
    expect(compiler.transform(TOY_SOURCE, { target: 'swift' }).code).toContain('let t = Toy("hi")')
    expect(compiler.transform(TOY_SOURCE, { target: 'kotlin' }).code).toContain('val t = Toy("hi")')
    const text = explainReport(
      TOY_SOURCE,
      join(app, 'src', 'Example.tsx'),
      compiler,
      app,
    ).lines.join('\n')
    expect(text).toContain('t = toy  [call recognizer, owner: @acme/toy]  payload: {"label":"hi"}')
    expect(text).not.toContain('NO emitter')
  })
})

// The real first-party plugin package, discovered the way an app's install would find it: through the
// manifest's `pyreon.native.plugin`, lazily, when a source file imports the package. This is the
// end-to-end proof that `@pyreon/native-compiler` carries no chart knowledge of its own.
describe('the real @pyreon/charts plugin package', () => {
  const CHARTS_DIR = resolve(
    dirname(fileURLToPath(import.meta.url)),
    '../../../../fundamentals/charts',
  )
  const CHART_SOURCE = `import { createChartHandle } from '@pyreon/charts'
export function A() { const chart = createChartHandle(); return <Text>x</Text> }`

  function installCharts() {
    const nm = join(app, 'node_modules', '@pyreon')
    mkdirSync(nm, { recursive: true })
    symlinkSync(CHARTS_DIR, join(nm, 'charts'), 'dir')
    setApp(['@pyreon/charts'], CHART_SOURCE)
  }

  it('is built (a missing lib/ would make every assertion below vacuous)', () => {
    expect(
      readFileSync(join(CHARTS_DIR, 'lib', 'native-plugin.js'), 'utf8').length,
    ).toBeGreaterThan(1000)
  })

  it('is listed with its owner, recognizer, runtime types and colour-scope providers', async () => {
    installCharts()
    const { lines, exitCode } = await pluginsReport(app, false)
    expect(exitCode).toBe(0)
    expect(lines).toContain('call recognizers (3):')
    expect(lines).toContain('  useColorMode  @pyreon/core  decls: color-mode')
    expect(lines).toContain('  useNativeModule  @pyreon/primitives  decls: native-module')
    expect(lines).toContain('  createChartHandle  @pyreon/charts  decls: chart-handle')
    expect(lines).toContain('  TooltipContent  @pyreon/charts')
    expect(lines).toContain('parse refinements (1):')
    expect(lines).toContain('colour-scope providers (3):')
    expect(lines).toContain('  @pyreon/ui-core  PyreonUI, PyreonUIProvider  @pyreon/charts')
    expect(lines).toContain('  @pyreon/charts  ChartThemeProvider  @pyreon/charts')
  })

  it('is NOT loaded when no source imports the package (lazy activation)', async () => {
    installCharts()
    expect(await discoverPlugins(app, join(app, 'src'))).toHaveLength(1)
    writeFileSync(
      join(app, 'src', 'Example.tsx'),
      'export function Example() { return <Text>x</Text> }',
    )
    expect(await discoverPlugins(app, join(app, 'src'))).toHaveLength(0)
  })

  it('explain attributes the chart handle to @pyreon/charts', async () => {
    installCharts()
    const found = await discoverPlugins(app, join(app, 'src'))
    const compiler = createCompiler({ discovered: found.map((d) => d.plugin) })
    const { lines } = explainReport(CHART_SOURCE, join(app, 'A.tsx'), compiler, app)
    expect(lines.join('\n')).toContain(
      'chart = chart-handle  [call recognizer, owner: @pyreon/charts]  payload: {}',
    )
  })
})

// The repo's example builds run the SOURCE entry (`bun packages/native/cli/src/cli.ts build …`), not the
// shipped bin. Its self-run guard called the plugin-less `main`, so every plugin-discovered library was
// compiled as if it had no native lowering — green exit, wrong output. Exit codes only (captured stdout
// is not deterministic under load); the proof is the file the plugin rewrote.
describe('the source entry (bun src/cli.ts)', () => {
  it('discovers package plugins, like the shipped bin', () => {
    addPackage('@acme/badge', declares(), pluginModule('badge', BADGE_BODY))
    setApp(['@acme/badge'], BADGE_SOURCE)
    const run = spawnSync(
      'bun',
      [
        SRC_ENTRY,
        'build',
        '--target=ios',
        `--source=${join(app, 'src')}`,
        `--out=${join(root, 'out')}`,
      ],
      { encoding: 'utf8', timeout: 60_000 },
    )
    expect(run.status).toBe(0)
    expect(readFileSync(join(root, 'out', 'Example.swift'), 'utf8')).toContain(
      'From package plugin',
    )
  })
})

describe('the shipped bin', () => {
  it('rejects an installed legacy plugin importing the current compiler version constant', () => {
    const nm = join(app, 'node_modules', '@pyreon')
    mkdirSync(nm, { recursive: true })
    const compilerDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../compiler')
    symlinkSync(compilerDir, join(nm, 'native-compiler'), 'dir')
    addPackage('@acme/legacy', declares(), `
import { NATIVE_COMPILER_PLUGIN_API_VERSION } from '@pyreon/native-compiler/plugin-api'
export default {
  name: '@acme/legacy',
  apiVersion: NATIVE_COMPILER_PLUGIN_API_VERSION,
  transformIR() { throw new Error('legacy transform must never execute') },
}`)
    setApp(['@acme/legacy'], "import '@acme/legacy'")
    const run = spawnSync('node', [BIN, 'plugins', `--app=${app}`], {
      encoding: 'utf8', timeout: 60_000,
    })
    expect(run.status).toBe(2)
    expect(run.stdout + run.stderr).toContain('requires API 1; this compiler supports API 2')
    expect(run.stdout + run.stderr).not.toContain('legacy transform must never execute')
  })

  it('runs `plugins` and `explain` and reports exit codes only', () => {
    addPackage('@acme/badge', declares(), pluginModule('badge'))
    setApp(['@acme/badge'], "import '@acme/badge'")
    const run = (...args: string[]) =>
      spawnSync('node', [BIN, ...args], { encoding: 'utf8', timeout: 60_000 })
    expect(run('plugins', `--app=${app}`).status).toBe(0)
    expect(run('plugins', `--app=${join(root, 'no-such-app')}`).status).toBe(0)
    expect(run('explain', join(app, 'src', 'Example.tsx'), `--app=${app}`).status).toBe(0)
    expect(run('explain').status).toBe(1)
  })
})

describe('remaining package-owned hook plugins', () => {
  it('discovers built core, router, primitives, hooks and hotkeys entries on both targets', async () => {
    const nm = join(app, 'node_modules', '@pyreon')
    mkdirSync(nm, { recursive: true })
    for (const [category, name] of [
      ['core', 'core'],
      ['core', 'router'],
      ['core', 'primitives'],
      ['fundamentals', 'hooks'],
      ['fundamentals', 'hotkeys'],
    ]) {
      const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../', category!, name!)
      expect(readFileSync(join(dir, 'lib/native-plugin.js'), 'utf8').length).toBeGreaterThan(0)
      symlinkSync(dir, join(nm, name!), 'dir')
    }
    const source = `import { useColorMode } from '@pyreon/core'; import { useNavigate, useParams } from '@pyreon/router'; import { useNativeModule } from '@pyreon/primitives'; import { useCounter, useInterval } from '@pyreon/hooks'; import { useHotkey } from '@pyreon/hotkeys'; export function Example() { const mode = useColorMode(); const navigate = useNavigate(); const { id } = useParams(); const bridge = useNativeModule('ToyBridge'); const count = useCounter(0); useInterval(() => count.inc(), 20); useHotkey('mod+s', () => navigate('/save')); return <Text>{mode + id}</Text> }`
    setApp(
      ['@pyreon/core', '@pyreon/router', '@pyreon/primitives', '@pyreon/hooks', '@pyreon/hotkeys'],
      source,
    )
    const found = await discoverPlugins(app, join(app, 'src'))
    expect(found.map((entry) => entry.plugin.name).sort()).toEqual([
      '@pyreon/core',
      '@pyreon/hooks',
      '@pyreon/hotkeys',
      '@pyreon/primitives',
      // @pyreon/core passes its exports on (`signal`).
      '@pyreon/reactivity',
      '@pyreon/router',
    ])
    const compiler = createCompiler({ discovered: found.map((entry) => entry.plugin) })
    for (const target of ['swift', 'kotlin'] as const) {
      const r = compiler.transform(source, { target })
      expect(r.warnings).toEqual([])
      expect(r.code).toContain('ToyBridge(')
      expect(r.code).toContain(target === 'swift' ? '.task {' : 'LaunchedEffect(Unit)')
      expect(r.code).toContain(target === 'swift' ? '.keyboardShortcut' : '.onPreviewKeyEvent')
      expect(r.code).toContain(
        target === 'swift' ? 'useNavigate(router: pyreonRouter)' : 'useNavigate()',
      )
      expect(r.code).not.toContain('useCounter(')
    }
  })
})

// Load the actual shipped package entry, rather than a compiler-local copy.
describe('package-owned singleton plugins', () => {
  for (const fixture of [
    {
      owner: 'store',
      className: 'PyreonStore_example',
      source: `import { defineStore } from '@pyreon/store'
      import { signal } from '@pyreon/reactivity'
      import { Text } from '@pyreon/primitives'
      const useExample = defineStore('example', () => { const amount = signal(0.5); return { amount } })
      export function Example() { const api = useExample(); return <Text>{api.store.amount()}</Text> }`,
    },
    {
      owner: 'state-tree',
      className: 'PyreonModel_example',
      source: `import { model } from '@pyreon/state-tree'
      import { Text } from '@pyreon/primitives'
      const example = model({ state: { amount: 0.5 } }).views(self => ({ doubled: () => self.amount() * 2 })).create()
      export function Example() { return <Text>{example.doubled()}</Text> }`,
    },
  ]) {
    it(`discovers the built ${fixture.owner} entry and emits both targets without a compiler fallback`, async () => {
      const ownerDir = resolve(
        dirname(fileURLToPath(import.meta.url)),
        '../../../../fundamentals',
        fixture.owner,
      )
      expect(
        readFileSync(join(ownerDir, 'lib', 'native-plugin.js'), 'utf8').length,
      ).toBeGreaterThan(1000)
      const nm = join(app, 'node_modules', '@pyreon')
      mkdirSync(nm, { recursive: true })
      symlinkSync(ownerDir, join(nm, fixture.owner), 'dir')
      const dependencies = [`@pyreon/${fixture.owner}`]
      if (fixture.owner === 'store') {
        const reactivityDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../core/reactivity')
        symlinkSync(reactivityDir, join(nm, 'reactivity'), 'dir')
        dependencies.push('@pyreon/reactivity')
      }
      setApp(dependencies, fixture.source)
      const found = await discoverPlugins(app, join(app, 'src'))
      // @pyreon/store passes exports of @pyreon/validation on.
      const passedOn = fixture.owner === 'store' ? ['@pyreon/validation'] : []
      expect(found.map((entry) => entry.plugin.name).sort()).toEqual([...dependencies, ...passedOn].sort())
      const compiler = createCompiler({ discovered: found.map((entry) => entry.plugin) })
      for (const target of ['swift', 'kotlin'] as const) {
        const bare = createCompiler().transform(fixture.source, { target })
        expect(bare.code).not.toContain(fixture.className)
        const result = compiler.transform(fixture.source, { target })
        expect(result.warnings).toEqual([])
        expect(result.code).toContain(
          target === 'swift' ? `final class ${fixture.className}` : `object ${fixture.className}`,
        )
        expect(result.code).toContain(
          `${fixture.className}${target === 'swift' ? '.shared' : ''}.${fixture.owner === 'store' ? 'amount' : 'doubled'}`,
        )
      }
    })
  }
})

describe('package-owned form plugin', () => {
  it('discovers the built form entry and lowers fields, submit values, and array rows on both targets', async () => {
    const ownerDir = resolve(
      dirname(fileURLToPath(import.meta.url)),
      '../../../../fundamentals/form',
    )
    expect(readFileSync(join(ownerDir, 'lib', 'native-plugin.js'), 'utf8').length).toBeGreaterThan(
      1000,
    )
    const nm = join(app, 'node_modules', '@pyreon')
    mkdirSync(nm, { recursive: true })
    symlinkSync(ownerDir, join(nm, 'form'), 'dir')
    const source = `import { useForm, useFieldArray } from '@pyreon/form'
      import { Stack, Text, Field, For } from '@pyreon/primitives'
      export function Example() {
        const form = useForm({ initialValues: { title: '' }, onSubmit: (values) => form.setValue('title', values.title) })
        const rows = useFieldArray(['first'])
        return <Stack><Field value={form.values().title} />
          <For each={rows.items()} by={(r) => r.key}>{(row) => <Text>{row.value()}</Text>}</For>
        </Stack>
      }`
    setApp(['@pyreon/form'], source)
    const found = await discoverPlugins(app, join(app, 'src'))
    // @pyreon/form passes exports of @pyreon/validation on.
    expect(found.map((entry) => entry.plugin.name).sort()).toEqual(['@pyreon/form', '@pyreon/validation'])
    expect(found.find((entry) => entry.plugin.name === '@pyreon/form')!.plugin.stubs).toBeDefined()
    const compiler = createCompiler({ discovered: found.map((entry) => entry.plugin) })
    for (const target of ['swift', 'kotlin'] as const) {
      expect(createCompiler().transform(source, { target }).code).not.toContain('= PyreonForm(')
      const result = compiler.transform(source, { target })
      expect(result.warnings).toEqual([])
      expect(result.code).toContain('PyreonForm(')
      expect(result.code).toContain('PyreonFieldArray(')
      expect(result.code).toContain('row.value')
      expect(result.code).not.toContain('row.value()')
      expect(result.code).toContain(
        target === 'swift' ? 'form.binding("title")' : 'form.setValue("title", it)',
      )
      expect(result.code).toContain(
        target === 'swift' ? 'values["title"] ?? ""' : 'values["title"] ?: ""',
      )
    }
  })
})

describe('package-owned UI core plugin', () => {
  it('discovers the built provider entry and lowers it on both targets', async () => {
    const ownerDir = resolve(
      dirname(fileURLToPath(import.meta.url)),
      '../../../../ui-system/ui-core',
    )
    expect(readFileSync(join(ownerDir, 'lib/native-plugin.js'), 'utf8')).toContain('PyreonUI')
    const nm = join(app, 'node_modules', '@pyreon')
    mkdirSync(nm, { recursive: true })
    symlinkSync(ownerDir, join(nm, 'ui-core'), 'dir')
    const source = `import { PyreonUI as Provider } from '@pyreon/ui-core'; export function Example() { return <Provider mode="dark"><Text>provider</Text></Provider> }`
    setApp(['@pyreon/ui-core'], source)
    const found = await discoverPlugins(app, join(app, 'src'))
    expect(found.map((entry) => entry.plugin.name)).toEqual(['@pyreon/ui-core'])
    const compiler = createCompiler({ discovered: found.map((entry) => entry.plugin) })
    for (const target of ['swift', 'kotlin'] as const) {
      const result = compiler.transform(source, { target })
      expect(result.warnings).toEqual([])
      expect(result.code).toContain(target === 'swift' ? 'Group {' : 'Column {')
      expect(result.code).toContain('provider')
      expect(result.code).not.toContain('PyreonUI(')
    }
  })
})

describe('package-owned state and styling frontends', () => {
  it('discovers reactivity through core peers before Plain Mode injects its imports', async () => {
    const nm = join(app, 'node_modules', '@pyreon')
    mkdirSync(nm, { recursive: true })
    for (const name of ['core', 'reactivity']) {
      const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../core', name)
      symlinkSync(dir, join(nm, name), 'dir')
    }
    const source = `import { state, derived } from '@pyreon/core/plain'
      export function Example() { let n = state(2); const doubled = derived(n * 2); return <Text>{doubled}</Text> }`
    // Reactivity is installed as core's peer, absent from the app manifest and raw source.
    setApp(['@pyreon/core'], source)
    expect([...collectImportSpecifiers(source)]).toEqual(['@pyreon/core/plain'])
    const found = await discoverPlugins(app, join(app, 'src'))
    expect(found.map((entry) => entry.plugin.name).sort()).toEqual(['@pyreon/core', '@pyreon/reactivity'])
    for (const target of ['ios', 'android']) {
      const out = join(root, target)
      const run = spawnSync('node', [BIN, 'build', `--target=${target}`, `--app=${app}`, `--source=${join(app, 'src')}`, `--out=${out}`], {
        encoding: 'utf8', timeout: 60_000,
      })
      expect(run.status, run.stdout + run.stderr).toBe(0)
      const code = readFileSync(join(out, `Example.${target === 'ios' ? 'swift' : 'kt'}`), 'utf8')
      expect(code).toContain(target === 'ios' ? '@State private var n: Int = 2' : 'mutableStateOf(2L)')
      // Integer `*` lowers through the overflow-safe helper (the web's result, never a trap or a wrap).
      expect(code).toContain(target === 'ios' ? 'pyreonMul(n, 2)' : 'pyreonMul(n, 2L)')
      expect(code).not.toMatch(/\b(?:signal|state|derived)\(/)
    }
  })

  it('loads the installed tooling entries and composes all owners on both targets', async () => {
    const packages = [
      ['core', 'reactivity'],
      ['ui-system', 'attrs'],
      ['ui-system', 'styler'],
      ['ui-system', 'rocketstyle'],
      ['ui-system', 'kinetic'],
      ['ui-system', 'kinetic-presets'],
    ] as const
    const nm = join(app, 'node_modules', '@pyreon')
    mkdirSync(nm, { recursive: true })
    for (const [category, name] of packages) {
      const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../', category, name)
      expect(readFileSync(join(dir, 'lib/native-plugin.js'), 'utf8').length).toBeGreaterThan(0)
      symlinkSync(dir, join(nm, name), 'dir')
    }
    const source = `import { signal as state, computed as derive } from '@pyreon/reactivity'
      import attrs from '@pyreon/attrs'; import styled from '@pyreon/styler'
      import rocketstyle from '@pyreon/rocketstyle'; import { kinetic } from '@pyreon/kinetic'
      import { fadeUp } from '@pyreon/kinetic-presets'
      const Row = attrs({ name: 'Row', component: Stack }).attrs({ padding: 2 })
      const Card = styled(Stack)\`padding: 8px;\`
      const Button = rocketstyle()({ name: 'Button', component: Stack }).theme(() => ({ padding: 4 }))
      const Motion = kinetic('div').preset(fadeUp)
      export function Example() { const n = state(2); const doubled = derive(() => n() * 2); return <Row><Card><Button><Motion><Text>{doubled()}</Text></Motion></Button></Card></Row> }`
    setApp(
      packages.map(([, name]) => `@pyreon/${name}`),
      source,
    )
    const found = await discoverPlugins(app, join(app, 'src'))
    expect(found.map((entry) => entry.plugin.name).sort()).toEqual(
      // @pyreon/rocketstyle passes exports of @pyreon/ui-core on.
      [...packages.map(([, name]) => `@pyreon/${name}`), '@pyreon/ui-core'].sort(),
    )
    const compiler = createCompiler({ discovered: found.map((entry) => entry.plugin) })
    for (const target of ['swift', 'kotlin'] as const) {
      const result = compiler.transform(source, { target })
      expect(result.warnings).toEqual([])
      expect(result.code).toContain('__kineticIn')
      expect(result.code).toContain(
        target === 'swift' ? '@State private var n: Int = 2' : 'mutableStateOf(2L)',
      )
      expect(result.code).not.toMatch(/\b(?:Row|Card|Button|Motion)[ ({]/)
    }
  })
})

it('discovers every installed package-owned plugin from its built manifest entry', async () => {
  const packagesDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..')
  const owners: string[] = []
  const nm = join(app, 'node_modules', '@pyreon')
  mkdirSync(nm, { recursive: true })
  for (const category of ['core', 'fundamentals', 'ui-system']) {
    for (const folder of readdirSync(join(packagesDir, category))) {
      const dir = join(packagesDir, category, folder)
      const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
      if (manifest.pyreon?.native?.plugin === undefined) continue
      expect(
        readFileSync(resolve(dir, manifest.pyreon.native.plugin), 'utf8').length,
      ).toBeGreaterThan(0)
      symlinkSync(dir, join(nm, folder), 'dir')
      owners.push(manifest.name)
    }
  }
  expect(owners.length).toBeGreaterThan(30)
  setApp(owners, owners.map((name) => `import '${name}'`).join('\n'))
  const found = await discoverPlugins(app, join(app, 'src'))
  expect(found.map((entry) => entry.plugin.name).sort()).toEqual(owners.sort())
  const compiler = createCompiler({ discovered: found.map((entry) => entry.plugin) })
  for (const target of ['swift', 'kotlin'] as const)
    expect(
      compiler.transform('function App() { return <Text>installed</Text> }', { target }).warnings,
    ).toEqual([])
})
