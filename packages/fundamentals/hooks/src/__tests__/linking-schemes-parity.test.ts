import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// An app opens the same schemes on every platform, from its own code (`useLinking().openUrl`) and from a page in its
// `<WebView>`. The list is written once per language and package, because each file ships without the others, so this
// test reads them all: a scheme added to one of them only is a source that behaves differently per platform.
const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8')

const schemes = (source: string, list: RegExp): string[] => {
  const body = list.exec(source)?.[1]
  if (body === undefined) throw new Error(`no scheme list matches ${String(list)}`)

  return [...body.matchAll(/['"]([a-z]+):?['"]/g)].map((m) => m[1]!).sort()
}

describe('useLinking — one scheme list on every platform', () => {
  const web = schemes(read('../useLinking.ts'), /ALLOWED_SCHEMES = new Set\(\[(.*?)\]\)/s)

  it('the web list is http, https, mailto, tel and sms', () => {
    expect(web).toEqual(['http', 'https', 'mailto', 'sms', 'tel'])
  })

  it('iOS opens the same list', () => {
    expect(schemes(read('../../native/swift/PyreonLinking.swift'), /schemes: Set<String> = \[(.*?)\]/s)).toEqual(web)
  })

  it('Android opens the same list', () => {
    expect(schemes(read('../../native/kotlin/com/pyreon/runtime/PyreonLinking.kt'), /SCHEMES: Set<String> = setOf\((.*?)\)/s)).toEqual(web)
  })

  it('a page in a <WebView> opens the same list', () => {
    const primitives = '../../../../core/primitives/native/'
    expect(schemes(read(`${primitives}swift-webview/PyreonWebView.swift`), /pyreonWebViewExternalSchemes: Set<String> = \[(.*?)\]/s)).toEqual(web)
    expect(schemes(read(`${primitives}kotlin-webview-host/com/pyreon/runtime/PyreonWebChromePolicy.kt`), /PYREON_EXTERNAL_SCHEMES: Set<String> = setOf\((.*?)\)/s)).toEqual(web)
  })
})
