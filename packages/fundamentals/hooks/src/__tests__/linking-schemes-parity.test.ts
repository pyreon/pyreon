import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// `useLinking().openUrl` opens the same schemes on every platform. The list is written three times, once per language, so
// this test reads all three: a scheme added to one of them only is a source that behaves differently per platform.
const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8')

const schemes = (source: string, list: RegExp): string[] => {
  const body = list.exec(source)?.[1]
  if (body === undefined) throw new Error(`no scheme list matches ${String(list)}`)

  return [...body.matchAll(/['"]([a-z]+):?['"]/g)].map((m) => m[1]!).sort()
}

describe('useLinking — one scheme list on every platform', () => {
  const web = schemes(read('../useLinking.ts'), /ALLOWED_SCHEMES = new Set\(\[(.*?)\]\)/s)

  it('the web list is http, https, mailto and tel', () => {
    expect(web).toEqual(['http', 'https', 'mailto', 'tel'])
  })

  it('iOS opens the same list', () => {
    expect(schemes(read('../../native/swift/PyreonLinking.swift'), /schemes: Set<String> = \[(.*?)\]/s)).toEqual(web)
  })

  it('Android opens the same list', () => {
    expect(schemes(read('../../native/kotlin/com/pyreon/runtime/PyreonLinking.kt'), /SCHEMES: Set<String> = setOf\((.*?)\)/s)).toEqual(web)
  })
})
