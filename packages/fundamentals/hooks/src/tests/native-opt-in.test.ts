// The Android runtime this package ships comes in two kinds of source dirs (see `pyreon.native` in package.json):
// `native/kotlin`, wired into every app that depends on @pyreon/hooks, and USE-gated dirs (`kotlinOptIn`), wired by
// `pyreon-native wire` only into an app whose source names the capability, together with the Maven artifacts and R8
// rules they declare. An import of an opt-in artifact from the always-wired dir would force that artifact on every
// app again (androidx.work did: every app got WorkManager's startup initializer, and a minified release without a
// Room keep rule died at launch). This holds the split.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const pkgDir = join(import.meta.dirname, '..', '..')

const native = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')).pyreon.native as {
  kotlin: string
  kotlinOptIn: { dir: string; whenUses: string[]; gradle: string[]; proguard?: string; degradable?: boolean }[]
}

const files: string[] = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')).files

function ktUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? ktUnder(p) : n.endsWith('.kt') ? [p] : []
  })
}

/** The Kotlin package prefix of a Maven group (`androidx.work:work-runtime` → `androidx.work`). */
const packageOf = (coordinate: string): string => coordinate.split(':')[0]!

describe('use-gated native capabilities stay out of the always-wired Kotlin dir', () => {
  it('declares the WorkManager edge as an opt-in on useBackgroundTasks', () => {
    const bg = native.kotlinOptIn.find((o) => o.whenUses.includes('useBackgroundTasks'))
    expect(bg?.gradle).toEqual(['androidx.work:work-runtime:2.10.1'])
    expect(existsSync(join(pkgDir, bg!.dir, 'com/pyreon/runtime/PyreonBackgroundTasksAndroid.kt'))).toBe(true)
    expect(readFileSync(join(pkgDir, bg!.proguard!), 'utf8')).toContain('-keep class * extends androidx.room.RoomDatabase { <init>(); }')
  })

  it('declares the androidx.webkit edge as an opt-in on WebView and every component lowering to it (#4958)', () => {
    const web = native.kotlinOptIn.find((o) => o.whenUses.includes('WebView'))
    expect(web?.gradle).toEqual(['androidx.webkit:webkit:1.18.0'])
    expect(web?.whenUses).toEqual(['WebView', 'FlowWebView', 'CodeWebView', 'RichTextWebView'])
    // DEGRADABLE: an app module that cannot take the artifact gets the late bridge and a warning, not a broken build
    // (the host finds the class by name and falls back). WorkManager is not: useBackgroundTasks needs its sources.
    expect(web?.degradable).toBe(true)
    expect(native.kotlinOptIn.find((o) => o.whenUses.includes('useBackgroundTasks'))?.degradable).toBeUndefined()
    const impl = join(pkgDir, web!.dir, 'com/pyreon/runtime/PyreonWebViewDocumentStartWebkit.kt')
    expect(readFileSync(impl, 'utf8')).toMatch(/^import androidx\.webkit\.WebViewCompat$/m)
    // The always-compiled seam finds the class by this name; R8 must keep exactly it, or a release falls back silently.
    const seam = readFileSync(join(pkgDir, native.kotlin, 'com/pyreon/runtime/PyreonWebViewDocumentStart.kt'), 'utf8')
    const name = /PYREON_WEBVIEW_DOCUMENT_START_IMPL = "([^"]+)"/.exec(seam)?.[1]
    expect(name).toBe('com.pyreon.runtime.PyreonWebViewDocumentStartWebkit')
    expect(readFileSync(join(pkgDir, web!.proguard!), 'utf8')).toContain(`-keep class ${name} { <init>(); }`)
    expect(readFileSync(impl, 'utf8')).toContain('class PyreonWebViewDocumentStartWebkit : PyreonWebViewDocumentStartScripts')
  })

  it.each(native.kotlinOptIn.map((o) => [o.dir, o] as const))('%s is published and its artifacts are imported only there', (_dir, optIn) => {
    expect(files, `${optIn.dir} must be in package.json "files" or the published app cannot wire it`).toContain(optIn.dir)
    const always = ktUnder(join(pkgDir, native.kotlin))
    for (const coordinate of optIn.gradle) {
      const offenders = always.filter((f) => new RegExp(`^import ${packageOf(coordinate).replaceAll('.', '\\.')}\\.`, 'm').test(readFileSync(f, 'utf8')))
      expect(offenders.map((f) => f.slice(pkgDir.length + 1)), `${coordinate} is opt-in, so no always-wired file may import it`).toEqual([])
    }
  })
})
