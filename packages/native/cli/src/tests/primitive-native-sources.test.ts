// Every runtime type the emit of a canonical primitive names ships in the app's build, and nothing else does (#5174).
//
// `<WebView>`, `<Audio>` and `<Video>` lower to `PyreonWebView`, `PyreonAudioPlayer` and `PyreonVideoPlayer`. Those
// shipped in `@pyreon/hooks`, which an app importing only `@pyreon/primitives` does not install, so Xcode failed with
// "cannot find 'PyreonWebView' in scope". Making primitives depend on hooks would compile ALL of hooks' native code
// (CoreBluetooth, CoreLocation, StoreKit, …) into every app, text-only ones included. So primitives ships the three
// hosts itself, each use-gated on the components that lower to it (`swiftOptIn` / `kotlinOptIn`).
//
// The app here is installed the way a package manager installs it: its declared dependencies plus everything they
// install (`installedDepNames`), and nothing else. Its build input is what `wire` computes (`wireApp`): the Swift dirs
// staged into the app target plus the SwiftPM runtimes, and the Kotlin source roots. The corpus goes through the real
// compiler on both targets, and each `Pyreon*` name the output references must be declared by a wired file.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { createCompiler } from '@pyreon/native-compiler'
import { FIRST_PARTY_PLUGINS } from '../../../../../scripts/native-first-party-plugins'
import { build } from '../build'
import { installedDepNames, readManifest } from '../native-sources'
import { wireApp, type NativeWiring } from '../wire'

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

let seq = 0

/** An app declaring `deps`, with node_modules holding exactly what installing them installs. */
function installedApp(deps: string[], files: Record<string, string>): string {
  const ws = workspacePackages()
  const app = join(root, `app-${seq++}`)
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

/** Every source file the wired build of `target` compiles: staged Swift plus the SwiftPM runtimes' Sources, or the Kotlin roots. */
function wiredFiles(wiring: NativeWiring, target: 'swift' | 'kotlin'): string[] {
  const dirs =
    target === 'swift'
      ? [...wiring.iosTargetSources.flatMap((t) => t.dirs), ...wiring.iosSpmPackages.map((p) => join(p.path, 'Sources'))]
      : wiring.androidSrcDirs

  return dirs.flatMap((dir) => filesIn(dir, target === 'swift' ? '.swift' : '.kt')).sort()
}

/** Every `Pyreon*` name declared by the files the wired build of `target` compiles. */
function declaredNames(wiring: NativeWiring, target: 'swift' | 'kotlin'): Set<string> {
  const names = new Set<string>()
  for (const file of wiredFiles(wiring, target)) {
    for (const m of readFileSync(file, 'utf8').matchAll(DECLARATION[target])) names.add(m[1]!)
  }
  // `import PyreonRuntime` / `import PyreonRouter` name the SwiftPM modules the app links.
  if (target === 'swift') for (const p of wiring.iosSpmPackages) names.add(p.module)

  return names
}

/** `file` (reached through the app's `node_modules` links) as its workspace path under `packages/`. */
const short = (file: string): string => realpathSync(file).slice(join(realpathSync(REPO), 'packages').length + 1)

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

/** Compile `source` as the app's only file for `target`, returning the `Pyreon*` names its output references. */
function referencedNames(app: string, target: 'swift' | 'kotlin'): Set<string> {
  const result = build({ source: join(app, 'src'), out: join(app, `out-${target}`), target, compiler })
  expect(result.filesCompiled).toBe(1)

  return new Set([...result.outputs.map((o) => o.code).join('\n').matchAll(/\bPyreon[A-Z]\w*/g)].map((m) => m[0]))
}

/** The wired files that come from `@pyreon/primitives`. */
const primitivesFiles = (wiring: NativeWiring, target: 'swift' | 'kotlin'): string[] =>
  wiredFiles(wiring, target).map(short).filter((f) => f.startsWith('core/primitives/'))

const TEXT_ONLY = `import { Stack, Text } from '@pyreon/primitives'
export function App() { return <Stack><Text>hi</Text></Stack> }
`

describe('a primitive’s emit names only types the app’s install ships (#5174)', () => {
  const app = installedApp(APP_DEPS, { 'App.tsx': PRIMITIVES })
  const wiring = wireApp(app)

  for (const target of ['swift', 'kotlin'] as const) {
    it(`${target}: every Pyreon* name in the output is declared by a wired file`, () => {
      const referenced = referencedNames(app, target)
      // Not vacuous: the corpus reaches the three hosts primitives ships use-gated.
      for (const name of ['PyreonWebView', 'PyreonVideoPlayer', 'PyreonAudioPlayer']) expect(referenced).toContain(name)
      const declared = declaredNames(wiring, target)
      expect([...referenced].filter((n) => !declared.has(n)).sort()).toEqual([])
    })
  }
})

describe('an app compiles only the primitives’ native code it uses (#5174)', () => {
  it('a Text/Stack-only app compiles the base runtime and router and nothing else, on both targets', () => {
    const wiring = wireApp(installedApp(APP_DEPS, { 'App.tsx': TEXT_ONLY }))
    const packagesOf = (target: 'swift' | 'kotlin'): string[] =>
      [...new Set(wiredFiles(wiring, target).map(short).map((f) => f.split('/').slice(0, 2).join('/')))].sort()
    expect(packagesOf('swift')).toEqual(['native/router-swift', 'native/runtime-swift'])
    expect(packagesOf('kotlin')).toEqual(['native/router-kotlin', 'native/runtime-kotlin'])
    // The Android build gets no extra Maven artifact or R8 rule either.
    expect(wiring.androidDependencies).toEqual([])
    expect(wiring.androidProguardFiles).toEqual([])
  })

  const R = 'com/pyreon/runtime/'
  const CASES = [
    {
      use: '<WebView src="https://example.com" />',
      swift: ['core/primitives/native/swift-webview/PyreonWebView.swift'],
      kotlin: [
        `core/primitives/native/kotlin-webview-host/${R}PyreonWebChromeAndroid.kt`,
        `core/primitives/native/kotlin-webview-host/${R}PyreonWebChromePolicy.kt`,
        `core/primitives/native/kotlin-webview-host/${R}PyreonWebView.kt`,
        `core/primitives/native/kotlin-webview-host/${R}PyreonWebViewDocumentStart.kt`,
        `core/primitives/native/kotlin-webview/${R}PyreonWebViewDocumentStartWebkit.kt`,
      ],
      gradle: ['androidx.webkit:webkit:1.18.0'],
      name: 'PyreonWebView',
    },
    {
      use: '<Audio src="https://x.test/a.mp3" />',
      swift: ['core/primitives/native/swift-audio/PyreonAudioEngineAVFoundation.swift', 'core/primitives/native/swift-audio/PyreonAudioPlayer.swift'],
      kotlin: [
        `core/primitives/native/kotlin-audio/${R}PyreonAudioEngineMedia3.kt`,
        `core/primitives/native/kotlin-audio/${R}PyreonAudioPlayer.kt`,
        `core/primitives/native/kotlin-audio/${R}PyreonAudioPlayerAndroid.kt`,
      ],
      gradle: [],
      name: 'PyreonAudioPlayer',
    },
    {
      use: '<Video src="https://x.test/a.mp4" />',
      swift: ['core/primitives/native/swift-video/PyreonVideoPlayer.swift'],
      kotlin: [`core/primitives/native/kotlin-video/${R}PyreonVideoPlayerAndroid.kt`],
      gradle: [],
      name: 'PyreonVideoPlayer',
    },
  ]
  for (const c of CASES) {
    it(`${c.use} gets exactly its own host on both targets, and its emit resolves`, () => {
      const tag = /^<(\w+)/.exec(c.use)![1]!
      const app = installedApp(APP_DEPS, {
        'App.tsx': `import { Stack, ${tag} } from '@pyreon/primitives'\nexport function App() { return <Stack>${c.use}</Stack> }\n`,
      })
      const wiring = wireApp(app)
      expect(primitivesFiles(wiring, 'swift')).toEqual(c.swift)
      expect(primitivesFiles(wiring, 'kotlin')).toEqual(c.kotlin)
      expect(wiring.androidDependencies).toEqual(c.gradle)
      for (const target of ['swift', 'kotlin'] as const) {
        const referenced = referencedNames(app, target)
        expect(referenced).toContain(c.name)
        const declared = declaredNames(wiring, target)
        expect([...referenced].filter((n) => !declared.has(n)).sort(), target).toEqual([])
      }
    })
  }
})
