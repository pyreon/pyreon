// The names that the native runtimes declare beside an app's code, which the app's own things step aside for
// (`own-names.ts`): the committed list is what the sources say, and holds what the compiled code calls.

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { shippedRuntimeSwift } from '../../scripts/gen-swift-reserved-names'
import { renderRuntimeNames, scanRuntimeNames, shippedRuntimeKotlin } from '../../scripts/gen-runtime-names'
import { isRuntimeName, nativeNames, ownName } from '../own-names'
import { RUNTIME_NAMES } from '../runtime-names'

/** The names in a repo that has these files. */
function namesOf(files: Readonly<Record<string, string>>): string[] {
  const repo = mkdtempSync(join(tmpdir(), 'pyreon-runtime-names-'))
  try {
    for (const [path, source] of Object.entries(files)) {
      mkdirSync(dirname(join(repo, path)), { recursive: true })
      writeFileSync(join(repo, path), source)
    }

    return scanRuntimeNames(repo)
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
}

describe('the names of the native runtimes', () => {
  it('are current: regenerate with `bun packages/native/compiler/scripts/gen-runtime-names.ts`', () => {
    const committed = readFileSync(join(import.meta.dirname, '../runtime-names.ts'), 'utf8')
    expect(committed).toBe(renderRuntimeNames(scanRuntimeNames()))
  })

  it('come from every runtime that an app gets, in both languages', () => {
    const files = [...shippedRuntimeSwift(), ...shippedRuntimeKotlin()]
    for (const end of [
      '/runtime-swift/Sources/PyreonRuntime/PyreonChartEngine.swift',
      '/router-swift/Sources/PyreonRouter/Hooks.swift',
      '/primitives/native/swift-webview/PyreonWebView.swift',
      '/runtime-kotlin/src/main/kotlin/com/pyreon/runtime/PyreonChartEngine.kt',
      '/router-kotlin/src/main/kotlin/com/pyreon/router/Hooks.kt',
      '/primitives/native/kotlin-webview-host/com/pyreon/runtime/PyreonWebView.kt',
    ]) expect(files.some((file) => file.endsWith(end)), end).toBe(true)
    expect(files.some((file) => /\/(tests?|Tests)\//.test(file))).toBe(false)
  })

  it.each(['useLoaderData', 'useNavigate', 'useParams', 'useRouter', 'compact', 'step', 'lttbIndices', 'minMaxBuckets'])('hold %s', (name) => {
    expect(RUNTIME_NAMES.has(name)).toBe(true)
  })

  it('are what a file declares for others: no type, no member, no local, and nothing private of Kotlin', () => {
    const swift = `import SwiftUI
// func inComment() {}
/* let inBlock = 1 */
public func open(at value: Double) -> Double {
  let local = 1
  return local
}
@MainActor func shown() {}
let limit = """
func inText() {}
"""
private func hidden() {}
fileprivate let hiddenToo = 1
public struct Card { func member() {} }
extension Card { func extended() {} }
`
    const kotlin = `package com.pyreon.runtime
fun plainOne(value: Double): Double = value
@Composable fun drawn() {}
internal fun <T> generic(value: T): T = value
val amount: Int = 2
private val ofItsFile = 3
fun String.extended(): String = this
val Card.member: Int get() = 1
fun interface Listener { fun heard() }
fun Upper() {}
class Card { fun inside() {} }
val text = "fun inText() {}"
`
    expect(namesOf({
      'packages/fundamentals/one/native/swift/One.swift': swift,
      'packages/fundamentals/one/native/tests/OneTests.swift': 'func inATest() {}',
      'packages/core/two/native/kotlin/com/pyreon/runtime/Two.kt': kotlin,
      'packages/native/router-kotlin/src/test/kotlin/com/pyreon/router/ThreeTest.kt': 'fun inATest() {}',
    })).toEqual(['amount', 'drawn', 'generic', 'hidden', 'hiddenToo', 'limit', 'open', 'plainOne', 'shown', 'text'])
  })

  it('are other ones for what an app declares, and so is each of them with an underscore', () => {
    for (const name of ['compact', 'compact_', 'compact__']) {
      expect(isRuntimeName(name)).toBe(true)
      expect(nativeNames(ownName(name))).toBe(`${name}_`)
      expect(nativeNames(ownName(name, true))).toBe(name)
    }
    expect(isRuntimeName('compactly')).toBe(false)
    expect(nativeNames(ownName('batch'))).toBe('batch')
  })
})
