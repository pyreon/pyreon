// The Swift and Kotlin stubs are a fifth of the compiler's size and only the
// compile gates need them, so they live behind `@pyreon/native-compiler/validators`.
// This walks the module graph of every OTHER entry, through static imports,
// re-exports and lazy `import()`s alike, and fails when one shares a module with
// it; then it looks for the stubs' text in the built `lib`.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSync } from 'oxc-parser'
import { describe, expect, it } from 'vitest'

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..')

const pkg = JSON.parse(readFileSync(join(SRC, '..', 'package.json'), 'utf8')) as {
  exports: Record<string, { bun: string }>
}

/** Declarations only the Swift and Kotlin stubs contain. */
const STUB_MARKERS = ['public struct PyreonPaymentActions {', 'class PyreonPaymentActions(val purchase:']

/** Computed specifiers cannot be followed, so each one is named here. This one, in web-host-bundle.ts, loads the app's own bundler. */
const COMPUTED = ['pathToFileURL(resolved).href']

/** The relative specifiers `code` loads at run time: `import`, `export … from` and `import('…')`. */
function runtimeSpecifiers(file: string, code: string): string[] {
  const { module, errors } = parseSync(file, code)
  if (errors.length > 0) throw new Error(`${file} does not parse: ${errors[0]!.message}`)
  const found: string[] = []
  for (const i of module.staticImports)
    {if (i.entries.length === 0 || i.entries.some((e) => !e.isType)) found.push(i.moduleRequest.value)}
  for (const e of module.staticExports)
    {for (const entry of e.entries) if (entry.moduleRequest && !entry.isType) found.push(entry.moduleRequest.value)}
  for (const d of module.dynamicImports) {
    const text = code.slice(d.moduleRequest.start, d.moduleRequest.end)
    const literal = /^(['"`])([^'"`$]*)\1$/.exec(text)
    if (literal) found.push(literal[2]!)
    else if (!COMPUTED.includes(text)) throw new Error(`${file} imports a computed specifier: ${text}`)
  }

  return found.filter((s) => s.startsWith('.') || s.startsWith('@pyreon/native-compiler'))
}

function reachable(entry: string): Set<string> {
  const seen = new Set<string>()
  const queue = [join(SRC, '..', entry)]
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (seen.has(file)) continue
    seen.add(file)
    for (const spec of runtimeSpecifiers(file, readFileSync(file, 'utf8'))) {
      const target = spec.startsWith('.')
        ? [`${join(dirname(file), spec)}.ts`, join(dirname(file), spec, 'index.ts'), join(dirname(file), spec)].find(existsSync)
        : join(SRC, '..', pkg.exports[`.${spec.slice('@pyreon/native-compiler'.length)}`]!.bun)
      if (target === undefined) throw new Error(`${relative(SRC, file)} imports ${spec}, which does not exist`)
      if (target.endsWith('.ts')) queue.push(target)
    }
  }

  return new Set([...seen].map((f) => relative(SRC, f)))
}

/** `lib/<entry>.js` and every chunk it loads, as one text. */
function builtText(entry: string): string {
  const lib = join(SRC, '..', 'lib')
  const seen = new Map<string, string>()
  const queue = [join(lib, entry)]
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (seen.has(file)) continue
    if (!existsSync(file)) throw new Error(`${file} is not built. Run \`bun scripts/bootstrap.ts\`.`)
    const code = readFileSync(file, 'utf8')
    seen.set(file, code)
    for (const spec of runtimeSpecifiers(file, code)) if (spec.startsWith('.')) queue.push(join(dirname(file), spec))
  }

  return [...seen.values()].join('\n')
}

describe('the validators entry', () => {
  const gates = reachable(pkg.exports['./validators']!.bun)
  const others = Object.keys(pkg.exports).filter((key) => key !== './validators')

  it('reaches the stubs, so the walk follows real imports', () => {
    expect([...gates]).toEqual(expect.arrayContaining(['swift-stubs.ts', 'kotlin-stubs.ts', 'validate.ts']))
  })

  it.each(others)('%s shares no module with it', (key) => {
    const files = reachable(pkg.exports[key]!.bun)
    expect(files.size).toBeGreaterThan(1)
    expect([...files].filter((f) => gates.has(f))).toEqual([])
  })

  // A new file with the stubs in it would share no module; their text would still show in the build.
  it.each(others)('%s is built without the stubs', (key) => {
    const text = builtText(key === '.' ? 'index.js' : `${key.slice(2)}.js`)
    expect(STUB_MARKERS.filter((marker) => text.includes(marker))).toEqual([])
  })

  it('is built with the stubs, so the markers are current', () => {
    const text = builtText('validators.js')
    expect(STUB_MARKERS.filter((marker) => !text.includes(marker))).toEqual([])
  })
})
