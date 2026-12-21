// The native runtime the canonical primitives lower to (`<WebView>` → PyreonWebView, `<Audio>` → PyreonAudioPlayer,
// `<Video>` → PyreonVideoPlayer) ships here, and ALL of it is USE-gated (see `pyreon.native` in package.json): a dir is
// compiled into an app only when the app's source names its component (#5174). An app that renders text and stacks
// compiles none of it, so WebKit, AVKit and Media3 code stays out of its binary. `pyreon-native wire` reads
// `swiftOptIn` / `kotlinOptIn`; this holds the layout that makes the gating real.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const pkgDir = join(import.meta.dirname, '..', '..')

const manifest = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')) as {
  files: string[]
  pyreon: {
    native: {
      swift?: unknown
      kotlin?: unknown
      swiftOptIn: { dir: string; whenUses: string[] }[]
      kotlinOptIn: { dir: string; whenUses: string[]; gradle?: string[]; proguard?: string; degradable?: boolean }[]
    }
  }
}

const native = manifest.pyreon.native

function filesUnder(dir: string, ext: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? filesUnder(p, ext) : n.endsWith(ext) ? [p] : []
  })
}

const WEB = ['WebView', 'FlowWebView', 'CodeWebView', 'RichTextWebView']

describe('the primitives’ native runtime is compiled only into apps that use it', () => {
  it('has no always-wired dir: no `swift` / `kotlin` declaration and no zero-config `native/swift` / `native/kotlin`', () => {
    expect(native.swift).toBeUndefined()
    expect(native.kotlin).toBeUndefined()
    // The resolver wires these two dirs by default when they exist, declared or not.
    expect(existsSync(join(pkgDir, 'native/swift'))).toBe(false)
    expect(existsSync(join(pkgDir, 'native/kotlin'))).toBe(false)
  })

  it('gates each host on the components that lower to it, on both targets', () => {
    const gates = (list: { dir: string; whenUses: string[] }[]): Record<string, string[]> =>
      Object.fromEntries(list.map((o) => [o.dir, o.whenUses]))
    expect(gates(native.swiftOptIn)).toEqual({
      'native/swift-webview': WEB,
      'native/swift-audio': ['Audio'],
      'native/swift-video': ['Video'],
    })
    expect(gates(native.kotlinOptIn)).toEqual({
      'native/kotlin-webview-host': WEB,
      'native/kotlin-webview': WEB,
      'native/kotlin-audio': ['Audio'],
      'native/kotlin-video': ['Video'],
    })
  })

  it('declares the androidx.webkit edge as a DEGRADABLE opt-in beside the WebView host (#4958)', () => {
    const web = native.kotlinOptIn.find((o) => o.dir === 'native/kotlin-webview')
    expect(web?.gradle).toEqual(['androidx.webkit:webkit:1.18.0'])
    // DEGRADABLE: an app module that cannot take the artifact gets the late bridge and a warning, not a broken build
    // (the host finds the class by name and falls back).
    expect(web?.degradable).toBe(true)
    const impl = join(pkgDir, web!.dir, 'com/pyreon/runtime/PyreonWebViewDocumentStartWebkit.kt')
    expect(readFileSync(impl, 'utf8')).toMatch(/^import androidx\.webkit\.WebViewCompat$/m)
    // The host finds the class by this name; R8 must keep exactly it, or a release falls back silently.
    const seam = readFileSync(join(pkgDir, 'native/kotlin-webview-host/com/pyreon/runtime/PyreonWebViewDocumentStart.kt'), 'utf8')
    const name = /PYREON_WEBVIEW_DOCUMENT_START_IMPL = "([^"]+)"/.exec(seam)?.[1]
    expect(name).toBe('com.pyreon.runtime.PyreonWebViewDocumentStartWebkit')
    expect(readFileSync(join(pkgDir, web!.proguard!), 'utf8')).toContain(`-keep class ${name} { <init>(); }`)
    expect(readFileSync(impl, 'utf8')).toContain('class PyreonWebViewDocumentStartWebkit : PyreonWebViewDocumentStartScripts')
  })

  it('imports androidx.webkit only from its own opt-in: the host must build for an app module without the artifact', () => {
    const others = native.kotlinOptIn.filter((o) => o.dir !== 'native/kotlin-webview')
    const offenders = others
      .flatMap((o) => filesUnder(join(pkgDir, o.dir), '.kt'))
      .filter((f) => /^import androidx\.webkit\./m.test(readFileSync(f, 'utf8')))
    expect(offenders.map((f) => f.slice(pkgDir.length + 1))).toEqual([])
  })

  it.each([...native.swiftOptIn, ...native.kotlinOptIn].map((o) => [o.dir] as const))('%s is published', (dir) => {
    expect(manifest.files, `${dir} must be in package.json "files" or the published app cannot wire it`).toContain(dir)
  })
})
