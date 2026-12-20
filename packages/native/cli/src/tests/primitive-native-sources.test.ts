// Every runtime type the emit of a canonical primitive names must ship in a package the app's install reaches (#5174).
//
// `<WebView>` lowers to `PyreonWebView` and `<Video>` to `PyreonVideoPlayer`; both ship co-located in
// `@pyreon/hooks`. An app that imports only `@pyreon/primitives` got no `@pyreon/hooks` installed, so `wire` could not
// find those sources and Xcode failed with "cannot find 'PyreonWebView' in scope"; an app that added `@pyreon/hooks` by
// hand was then told by `pyreon doctor` that the dependency was unused. The package whose lowering names a type must
// bring the package that declares it.
//
// The app here is installed the way a package manager installs it: its declared dependencies plus everything they
// install (`installedDepNames`), and nothing else. The corpus goes through the real compiler on both targets, and
// each `Pyreon*` name the output references must be declared by a source dir that `wire`'s resolution returns.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { createCompiler } from '@pyreon/native-compiler'
import { FIRST_PARTY_PLUGINS } from '../../../../../scripts/native-first-party-plugins'
import { build } from '../build'
import { installedDepNames, readManifest, resolveNativeSources, swiftModules, type NativeSourceResolution } from '../native-sources'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..')
const compiler = createCompiler({ discovered: FIRST_PARTY_PLUGINS })
const root = mkdtempSync(join(tmpdir(), 'pyreon-primitive-native-sources-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

/** Workspace package name → its directory. */
function workspacePackages(): Map<string, string> {
  const out = new Map<string, string>()
  const packages = join(REPO, 'packages')
  for (const group of readdirSync(packages)) {
    const groupDir = join(packages, group)
    if (!statSync(groupDir).isDirectory()) continue
    for (const pkg of readdirSync(groupDir)) {
      const name = readManifest(join(groupDir, pkg))?.name
      if (name !== undefined) out.set(name, join(groupDir, pkg))
    }
  }

  return out
}

/** An app declaring `deps`, with node_modules holding exactly what installing them installs. */
function installedApp(deps: string[], files: Record<string, string>): string {
  const ws = workspacePackages()
  const app = join(root, `app-${deps.length}-${Object.keys(files).join('-')}`)
  mkdirSync(join(app, 'src'), { recursive: true })
  mkdirSync(join(app, 'node_modules', '@pyreon'), { recursive: true })
  const installed = new Set<string>()
  const queue = [...deps]
  while (queue.length > 0) {
    const name = queue.shift()!
    if (installed.has(name) || !ws.has(name)) continue
    installed.add(name)
    symlinkSync(ws.get(name)!, join(app, 'node_modules', name))
    queue.push(...installedDepNames(readManifest(ws.get(name)!)!))
  }
  writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'app', private: true, dependencies: Object.fromEntries(deps.map((d) => [d, '*'])) }))
  for (const [name, text] of Object.entries(files)) writeFileSync(join(app, 'src', name), text)

  return app
}

function filesIn(dir: string, ext: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e)
    if (statSync(p).isDirectory()) filesIn(p, ext, out)
    else if (p.endsWith(ext)) out.push(p)
  }

  return out
}

const DECLARATION: Record<'swift' | 'kotlin', RegExp> = {
  swift: /\b(?:struct|class|enum|protocol|actor|typealias|func)\s+(Pyreon\w+)/g,
  kotlin: /\b(?:class|object|interface|typealias|fun|val)\s+(?:[\w<>, ]+\.)?(Pyreon\w+)/g,
}

/** Every `Pyreon*` name declared by the source dirs the resolution hands the build of `target`. */
function declaredNames(res: NativeSourceResolution, target: 'swift' | 'kotlin'): Set<string> {
  const dirs = target === 'swift' ? res.swift.map((s) => s.dir) : [...res.kotlin, ...(res.kotlinOptIn ?? [])].map((s) => s.dir)
  const names = new Set<string>()
  for (const dir of dirs) {
    for (const file of filesIn(dir, target === 'swift' ? '.swift' : '.kt')) {
      for (const m of readFileSync(file, 'utf8').matchAll(DECLARATION[target])) names.add(m[1]!)
    }
  }

  return names
}

const PRIMITIVES = `import { Audio, Button, Field, Heading, Icon, Image, Inline, Layer, Link, Modal, Press, Scroll, Select, Spacer, Stack, Text, Toggle, Video, WebView } from '@pyreon/primitives'

export function App() {
  return (
    <Scroll>
      <Stack>
        <Heading>h</Heading>
        <Inline><Text>t</Text><Spacer /></Inline>
        <Layer><Icon name="check" /></Layer>
        <Image src="https://x.test/a.png" alt="a" />
        <Video src="https://x.test/a.mp4" />
        <Audio src="https://x.test/a.mp3" />
        <WebView src="https://example.com" />
        <WebView html="<p>hi</p>" />
        <Button onPress={() => {}}>b</Button>
        <Press onPress={() => {}}><Text>p</Text></Press>
        <Link to="/x">l</Link>
        <Field value="" onChangeText={() => {}} />
        <Select value="a" options={[{ value: 'a', label: 'A' }]} onChange={() => {}} />
        <Toggle value={true} onChange={() => {}} />
        <Modal open={false} onClose={() => {}}><Text>m</Text></Modal>
      </Stack>
    </Scroll>
  )
}
`

// What `create-multiplatform` declares (the libraries and the four native runtimes), minus everything else: nothing
// that only a primitive's lowering needs.
const APP_DEPS = [
  '@pyreon/core',
  '@pyreon/reactivity',
  '@pyreon/primitives',
  '@pyreon/native-runtime-swift',
  '@pyreon/native-router-swift',
  '@pyreon/native-runtime-kotlin',
  '@pyreon/native-router-kotlin',
]

describe('a primitive’s emit names only types the app’s install ships (#5174)', () => {
  const app = installedApp(APP_DEPS, { 'App.tsx': PRIMITIVES })
  const res = resolveNativeSources(app, { transitiveScope: 'first-party' })

  for (const target of ['swift', 'kotlin'] as const) {
    it(`${target}: every Pyreon* name in the output is declared by a resolved source dir`, () => {
      const out = join(root, `out-${target}`)
      const result = build({ source: join(app, 'src'), out, target, compiler })
      expect(result.filesCompiled).toBe(1)
      const code = result.outputs.map((o) => o.code).join('\n')
      const referenced = new Set([...code.matchAll(/\bPyreon[A-Z]\w*/g)].map((m) => m[0]))
      // Not vacuous: the corpus reaches the primitives whose types ship in another package (`@pyreon/hooks`).
      for (const name of ['PyreonWebView', 'PyreonVideoPlayer', 'PyreonAudioPlayer']) expect(referenced).toContain(name)
      const declared = declaredNames(res, target)
      // `import PyreonRuntime` / `import PyreonRouter` name the Swift modules the resolved dirs compile into.
      if (target === 'swift') for (const module of swiftModules(res)) declared.add(module)
      expect([...referenced].filter((n) => !declared.has(n)).sort()).toEqual([])
    })
  }
})
