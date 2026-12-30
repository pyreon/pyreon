/**
 * The messages are the ones the runtimes print (Node 26, Bun 1.4, Vite 8,
 * vitest, Chromium), copied from a run, not written from memory.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { isPackageMissing } from '../missing-package.ts'

describe('isPackageMissing', () => {
  it.each([
    ['Node and Bun', "Cannot find package 'sharp' imported from /app/lib/image.js", 'sharp'],
    ['a path in the package', "Cannot find package 'pdfmake/build/pdfmake' imported from /app/a.js", 'pdfmake'],
    ['a scoped package', "Cannot find package '@pyreon/zero' imported from /app/a.js", '@pyreon/zero'],
    ['CommonJS', "Cannot find module '@pyreon/zero/server'\nRequire stack:\n- /app/a.js", '@pyreon/zero'],
    ['Vite, an optional peer in a page', 'Could not resolve "docx" imported by "@pyreon/document". Is it installed?', 'docx'],
    ['Vite, a module on the server', 'Failed to load url sharp (resolved id: sharp) in /app/a.ts. Does the file exist?', 'sharp'],
    ['Vite, a source file', 'Failed to resolve import "docx" from "src/a.ts". Does the file exist?', 'docx'],
    ['a browser', 'Failed to resolve module specifier "docx". Relative references must start with either "/", "./", or "../".', 'docx'],
  ])('%s', (_who, message, name) => {
    expect(isPackageMissing(new Error(message), name)).toBe(true)
    expect(isPackageMissing(new Error(message), 'other', name)).toBe(true)
    expect(isPackageMissing(new Error(message), 'other')).toBe(false)
  })

  it.each([
    ['a package that it needs', "Cannot find package 'detect-libc' imported from /app/node_modules/sharp/lib/sharp.js"],
    ['a longer name', "Cannot find package 'sharp-cli' imported from /app/a.js"],
    ['a file of its own that is gone', "Cannot find module '/app/node_modules/sharp/lib/gone.js' imported from /app/a.js"],
    ['a binary for another platform', 'Could not load the "sharp" module using the darwin-arm64 runtime'],
    ['a chunk that is gone after a deployment', 'Failed to fetch dynamically imported module: https://app.test/assets/sharp-a1b2.js'],
    ['nothing said', ''],
  ])('not %s', (_what, message) => {
    expect(isPackageMissing(new Error(message), 'sharp')).toBe(false)
  })

  it('a dot in a name is a dot', () => {
    expect(isPackageMissing(new Error("Cannot find package 'socketxio'"), 'socket.io')).toBe(false)
    expect(isPackageMissing(new Error("Cannot find package 'socket.io'"), 'socket.io')).toBe(true)
  })

  it('reads the cause of a wrapped error, also of one that is its own cause', () => {
    const missing = new Error("Cannot find package 'sharp' imported from /app/a.js")
    expect(isPackageMissing(new Error('mocking failed', { cause: missing }), 'sharp')).toBe(true)

    const circle = new Error('a')
    circle.cause = circle
    expect(isPackageMissing(circle, 'sharp')).toBe(false)
  })

  it.each([undefined, null, 'sharp', 7])('something thrown that is no error: %s', (thrown) => {
    expect(isPackageMissing(thrown, 'sharp')).toBe(false)
  })
})

describe('the errors of the runtime that runs this', () => {
  let root = ''

  const put = (path: string, text: string): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'pyreon-missing-package-'))
    put('node_modules/needs-more/package.json', '{"name":"needs-more","type":"module","main":"./index.js"}')
    put('node_modules/needs-more/index.js', "import 'inner-gone'")
    put('node_modules/broken/package.json', '{"name":"broken","type":"module","main":"./index.js"}')
    put('node_modules/broken/index.js', "throw new Error('no binary for this platform')")
    put('ask.mjs', `const out = {}
for (const name of ['gone', '@scope/gone/sub', 'needs-more', 'broken']) await import(name).catch((error) => { out[name] = error.message })
console.log(JSON.stringify(out))`)
  })

  afterAll(() => rmSync(root, { recursive: true, force: true }))

  it('tells a missing package from one that does not load', () => {
    const said = JSON.parse(execFileSync(process.execPath, [join(root, 'ask.mjs')], { encoding: 'utf8' })) as Record<string, string>
    const missing = (name: string, packageName = name): boolean => isPackageMissing({ message: said[name] }, packageName)
    expect(missing('gone')).toBe(true)
    expect(missing('@scope/gone/sub', '@scope/gone')).toBe(true)
    expect(missing('needs-more')).toBe(false)
    expect(missing('needs-more', 'inner-gone')).toBe(true)
    expect(missing('broken')).toBe(false)
  })
})
