import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseSync } from 'oxc-parser'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { generateApiRouteModule } from '../api-routes'
import { identifierPart, jsIdentifier, jsStringLiteral, singleQuotedLiteral } from '../codegen-literal'
import { generateMiddlewareModule, generateRouteModule } from '../fs-router'
import { generateIconSetSource, generateNamedIconSetsSource } from '../icons-plugin'

// Filesystem-derived strings (route paths, action ids) are embedded into
// generated virtual-module SOURCE. The literal must round-trip to exactly the
// original string for ANY input — a path containing a quote, a backslash, a
// JS line terminator or `</script>` must not close the literal or inject code.
const HOSTILE = [
  '/src/routes/plain.tsx',
  '/src/routes/quo"te.tsx',
  '/src/routes/back\\slash.tsx',
  '/src/routes/ls\u2028ps\u2029.tsx',
  '/src/routes/</script><script>alert(1)</script>.tsx',
  '/src/routes/"); globalThis.pwned = 1; ("',
]

describe('jsStringLiteral', () => {
  for (const value of HOSTILE) {
    it(`round-trips ${JSON.stringify(value)}`, () => {
      const lit = jsStringLiteral(value)
      expect(new Function(`return ${lit}`)()).toBe(value)
      expect(lit).not.toMatch(/[<>\u2028\u2029]/)
    })
  }

  it('leaves realistic import paths byte-identical to JSON.stringify', () => {
    const p = '/Users/me/app/src/routes/blog/[slug].tsx'
    expect(jsStringLiteral(p)).toBe(JSON.stringify(p))
  })
})

describe('generated modules with a hostile route file name', () => {
  // A `"` is a legal file-name character on macOS/Linux. Before routing every
  // specifier through jsStringLiteral, the loader / error / getStaticPaths /
  // middleware / action sites interpolated the path raw inside `"…"`, so this
  // file name closed the literal and produced unparseable (or injected) code.
  const NAME = 'x"); globalThis.pwned = 1; ("y.tsx'
  let dir: string

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'pyreon-codegen-literal-'))
    writeFileSync(
      join(dir, NAME),
      'export const middleware = () => {}\nexport async function loader() { return 1 }\nexport async function getStaticPaths() { return [] }\nexport function error() { return null }\nexport default function Page() { return null }\n',
    )
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('route module still parses', () => {
    const code = generateRouteModule([NAME], dir)
    expect(parseSync('routes.js', code, { sourceType: 'module' }).errors).toEqual([])
  })

  it('middleware module still parses', () => {
    const code = generateMiddlewareModule([NAME], dir)
    expect(code).toContain('middleware')
    expect(parseSync('mw.js', code, { sourceType: 'module' }).errors).toEqual([])
  })
})

// One mangler for every user-controlled name that becomes a BINDING in
// generated source (collection names in zero-content, icon file names, set
// keys). #5004: `docs-en` became `const __docs-en_modules`, which no parser
// accepts. The original string stays the lookup key; only the binding changes.
describe('jsIdentifier', () => {
  const parsesAsBinding = (id: string): boolean =>
    parseSync('b.js', `const ${id} = 1; export { ${id} }`, { sourceType: 'module' }).errors.length === 0

  it.each([
    ['docs', 'docs'],
    ['docs_en', 'docs_en'],
    ['$x', '$x'],
    ['CheckCircle', 'CheckCircle'],
  ])('leaves the valid identifier %j unchanged', (raw, expected) => {
    expect(jsIdentifier(raw, new Set())).toBe(expected)
  })

  it.each([
    ['docs-en', 'docs_en'],
    ['docs.en', 'docs_en'],
    ['a b', 'a_b'],
    ['2024', '_2024'],
    ['', '_'],
    ['über', '_ber'],
    ['default', 'default_'],
    ['class', 'class_'],
    ['new', 'new_'],
    ['eval', 'eval_'],
    ['await', 'await_'],
    ['x"); globalThis.pwned = 1; ("', 'x____globalThis_pwned___1____'],
  ])('mangles %j into a valid, non-reserved binding', (raw, expected) => {
    const id = jsIdentifier(raw, new Set())
    expect(id).toBe(expected)
    expect(parsesAsBinding(id)).toBe(true)
  })

  it('suffixes a collision with the names already taken, deterministically', () => {
    const taken = new Set(['_setRegistry'])
    expect(jsIdentifier('docs-en', taken)).toBe('docs_en')
    expect(jsIdentifier('docs_en', taken)).toBe('docs_en_')
    expect(jsIdentifier('docs.en', taken)).toBe('docs_en__')
    expect(jsIdentifier('_setRegistry', taken)).toBe('_setRegistry_')
    const again = new Set(['_setRegistry'])
    expect(['docs-en', 'docs_en', 'docs.en'].map((n) => jsIdentifier(n, again))).toEqual([
      'docs_en',
      'docs_en_',
      'docs_en__',
    ])
  })

  it('identifierPart only replaces characters (callers compose the full name)', () => {
    expect(identifierPart('docs-en')).toBe('docs_en')
    expect(identifierPart('2024')).toBe('2024')
  })
})

describe('singleQuotedLiteral', () => {
  it('keeps the quote style generated files always had for an ordinary path', () => {
    expect(singleQuotedLiteral('./icons/check.svg?raw')).toBe("'./icons/check.svg?raw'")
  })

  it.each(["./icons/it's.svg", './icons/back\\slash.svg', './icons/a\nb.svg', './icons/</script>.svg'])(
    'round-trips %j through an escaped literal',
    (value) => {
      const lit = singleQuotedLiteral(value)
      expect(new Function(`return ${lit}`)()).toBe(value)
    },
  )
})

describe('generated icon modules with hostile icon file names', () => {
  // `new.svg` (a common icon) bound `import new from …`; `create-icon.svg`
  // collided with the imported `createIcon`; `icon.svg` exported a second
  // `Icon`; a quote in a file name closed the import specifier.
  const FILES = ['new.svg', 'create-icon.svg', 'icon.svg', 'class.svg', "it's.svg", '9-dots.svg', 'check-circle.svg']
  const parseTsx = (code: string) => parseSync('icons.gen.tsx', code, { sourceType: 'module', lang: 'tsx' }).errors

  it('single set parses, and an ordinary icon keeps its names', () => {
    const code = generateIconSetSource(FILES, { mode: 'inline', importDir: './icons' })
    expect(parseTsx(code)).toEqual([])
    expect(code).toContain("import checkCircle from './icons/check-circle.svg?raw'")
    expect(code).toContain('export const CheckCircle = /*#__PURE__*/ createIcon(checkCircle)')
    expect(code).toContain('import new_ from')
    expect(code).toContain('import createIcon_ from')
    expect(code).toContain('export const Icon_ = ')
    expect(code).toContain('"new": new_,')
  })

  it('named sets parse, and a set component keeps its name', () => {
    const code = generateNamedIconSetsSource([
      { key: 'ui', files: FILES, mode: 'inline', importDir: './icons/ui' },
      { key: 'brand\nmarks', files: ['new.svg'], mode: 'image', importDir: './icons/brand' },
    ])
    expect(parseTsx(code)).toEqual([])
    expect(code).toContain('export const UiIcon = /*#__PURE__*/ createNamedIcon(UiIcon_REGISTRY)')
    // set `ui` + icon `icon` → `UiIcon`, which is the set's component.
    expect(code).toContain('export const UiIcon_ = ')
  })
})

describe('generated API route module with a hostile route file name', () => {
  it('still parses and imports exactly that file', () => {
    const file = 'api/x"; globalThis.pwned = 1; ("y.ts'
    const code = generateApiRouteModule([file], '/src/routes')
    expect(parseSync('api.js', code, { sourceType: 'module' }).errors).toEqual([])
    expect(code).toContain(`from ${jsStringLiteral(`/src/routes/${file}`)}`)
  })
})
