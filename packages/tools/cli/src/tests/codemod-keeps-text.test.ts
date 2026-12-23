/**
 * What `pyreon upgrade` owes the text it does not migrate: every comment stays, next to the name it was written for,
 * and a CRLF file stays a CRLF file.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CODEMODS, type Codemod } from '../codemods'
import { applyCodemod, sameLine } from '../codemods/apply'
import { formUseFormFields } from '../codemods/form-use-form-fields'
import { createExportMoveCodemod, internalExportsSubpath } from '../codemods/internal-exports-subpath'
import { TypeScriptMissing } from '../typescript'
import { routerServerLoaderFunctions } from '../codemods/router-server-loader-functions'
import { routerTabsFunction } from '../codemods/router-tabs-function'
import { zeroRemoveViteOption } from '../codemods/zero-remove-vite-option'
import { upgrade } from '../upgrade'

const move = createExportMoveCodemod([
  { from: '@pyreon/x', to: '@pyreon/x/one', names: ['_a', '_b'] },
  { from: '@pyreon/x', to: '@pyreon/x/two', names: ['_c'] },
])

const run = (source: string) => move.transform(source, 'a.ts')
const UNCHANGED = { next: null, byHand: [] }
const lines = (...text: string[]) => `${text.join('\n')}\n`

describe('moving specifiers keeps the comments', () => {
  it('sends each comment with the name it is written next to', () => {
    const source = lines(
      'import {',
      '  // about _a',
      '  _a, // why _a',
      '  /** about keep */',
      '  keep,',
      '  _c /* before the comma */, // why _c',
      '  /* inline */ other,',
      '  // the end',
      "} from '@pyreon/x'",
    )
    expect(run(source)).toBe(
      lines(
        'import {',
        '  /** about keep */',
        '  keep,',
        '  /* inline */ other,',
        '  // the end',
        "} from '@pyreon/x'",
        'import {',
        '  // about _a',
        '  _a, // why _a',
        "} from '@pyreon/x/one'",
        'import {',
        '  _c, /* before the comma */ // why _c',
        "} from '@pyreon/x/two'",
      ),
    )
  })

  it('puts the comma before the comment when the last name was not the last before', () => {
    expect(run(lines('import {', '  keep,', '  _a, // one', '  _b // two', "} from '@pyreon/x'"))).toBe(
      lines('import {', '  keep', "} from '@pyreon/x'", 'import {', '  _a, // one', '  _b // two', "} from '@pyreon/x/one'"),
    )
    expect(run(lines('import {', '  _a, // one', '  _c, // two', '  _b // three', "} from '@pyreon/x'"))).toBe(
      lines(
        'import {',
        '  _a, // one',
        '  _b // three',
        "} from '@pyreon/x/one'",
        'import {',
        '  _c // two',
        "} from '@pyreon/x/two'",
      ),
    )
  })

  it('leaves a declaration that moves as a whole as it was, but for its specifier', () => {
    const source = lines('import /* x */ {', '  // about _a', '  _a,', '  // the end', "} /* y */ from '@pyreon/x' // why")
    expect(run(source)).toBe(source.replace("'@pyreon/x'", "'@pyreon/x/one'"))
  })

  it('adds the new declaration after a comment that ends the old one', () => {
    expect(run(`import { _a, keep } from '@pyreon/x' // why\nnext()\n`)).toBe(
      `import { keep } from '@pyreon/x' // why\nimport { _a } from '@pyreon/x/one'\nnext()\n`,
    )
  })

  it('keeps the comments around a default import that is left alone', () => {
    expect(run(lines('import def, // about def', '{', '  _a,', '  // the end', "} from '@pyreon/x'"))).toBe(
      lines('import def // about def', " from '@pyreon/x'", 'import {', '  _a,', '  // the end', "} from '@pyreon/x/one'"),
    )
  })

  it('sends a comment before the closing brace with the last name, on its line only', () => {
    expect(run(`import { keep, _a /* k */ } from '@pyreon/x'\n`)).toBe(
      `import { keep } from '@pyreon/x'\nimport { _a /* k */ } from '@pyreon/x/one'\n`,
    )
    expect(run(`import { keep, _a, /* k */ } from '@pyreon/x'\n`)).toBe(
      `import { keep, } from '@pyreon/x'\nimport { _a, /* k */ } from '@pyreon/x/one'\n`,
    )
  })

  it.each(['// @ts-expect-error no types', '// @ts-ignore', '// eslint-disable-next-line import/order', '/* oxlint-disable-next-line */', '// oxfmt-ignore', '// deno-lint-ignore no-explicit-any'])(
    'does not guess which half `%s` is for',
    (directive) => {
      const cm: Codemod = { ...internalExportsSubpath, ...move }
      const applied = applyCodemod(cm, `${directive}\nimport { _a, keep } from '@pyreon/x'\n`, 'a.ts')
      expect(applied).toEqual({
        next: null,
        byHand: [{ line: 2, message: `import _a from '@pyreon/x/one'. The import splits in two, and \`${directive}\` belongs to one of them` }],
      })
      // One declaration stays one declaration, so the directive still fits.
      expect(run(`${directive}\nimport { _a } from '@pyreon/x'\n`)).toBe(`${directive}\nimport { _a } from '@pyreon/x/one'\n`)
    },
  )

  it('names every import of a file that it leaves to the author, because the next upgrade does not look again', () => {
    const source = `import { _c } from '@pyreon/x'\nimport { other } from '@pyreon/x'\n// @ts-ignore\nimport { _a, keep } from '@pyreon/x'\nexport { _a as a, keep as k } from '@pyreon/x'\n`
    const { next, byHand } = applyCodemod({ ...internalExportsSubpath, ...move }, source, 'a.ts')
    const rest = 'The codemod leaves the whole file to you, because one of its imports needs a decision'
    expect(next).toBeNull()
    expect(byHand).toEqual([
      { line: 1, message: `import _c from '@pyreon/x/two'. ${rest}` },
      { line: 4, message: `import _a from '@pyreon/x/one'. The import splits in two, and \`// @ts-ignore\` belongs to one of them` },
      { line: 5, message: `export _a as a from '@pyreon/x/one'. ${rest}` },
    ])
  })

  it('loses no comment and no name, wherever they stand', () => {
    const names = ['_a', 'keep', '_b', '_c', 'other']
    let seed = 7
    const pick = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    for (let round = 0; round < 500; round++) {
      let id = 0
      const comment = (): string => ['', `/* c${id++} */`, `// c${id++}\n`, `\n/* c${id++}\n more */`, '\n'][pick(5)]!
      const used = names.filter(() => pick(3) > 0)
      if (used.length === 0) continue
      const owner = new Map<string, string>()
      const after = (n: string): string => {
        const text = comment()
        const own = /^\/[/*] (c\d+)/.exec(text)
        if (own) owner.set(own[1]!, n)

        return text
      }
      const list = used.map((n) => `${comment()} ${n} ${after(n)}`).join(',') + (pick(2) ? ',' : '')
      const source = `import ${pick(3) === 0 ? 'def, ' : ''}{${list}${comment()}} from '@pyreon/x'\n`
      const out = run(source) ?? source
      for (const c of source.match(/\bc\d+\b/g) ?? []) expect(out.match(new RegExp(`\\b${c}\\b`, 'g')), source).toHaveLength(1)
      // The result still parses, and every name is imported once, from where it lives now.
      const again = run(out)
      expect(again, `${source}\n=>\n${out}`).toBeNull()
      // A comment that follows a name on its line is in the declaration that holds the name.
      for (const [c, n] of owner) {
        const holder = out.split(/(?<='@pyreon[^']*')\n/).find((d) => new RegExp(`\\b${c}\\b`).test(d))
        expect(holder, `${source}\n=>\n${out}`).toMatch(new RegExp(`(?<!\\w)${n}\\b`))
      }
      const bare = out.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')
      for (const n of used) {
        const from = n === '_c' ? '/two' : n.startsWith('_') ? '/one' : ''
        const declarations = bare.match(/import[^']*'[^']*'/g) ?? []
        const holding = declarations.filter((d) => new RegExp(`\\b${n}\\b`).test(d))
        expect(holding, out).toHaveLength(1)
        expect(holding[0]).toContain(`'@pyreon/x${from}'`)
      }
    }
  })
})

describe('applyCodemod', () => {
  it('gives inserted lines the CRLF ending of the file', () => {
    const source = `import { _resetIdCounter, h } from '@pyreon/core'\r\n\r\nh('a')\r\n`
    expect(applyCodemod(internalExportsSubpath, source, 'a.ts')).toEqual({
      next: `import { h } from '@pyreon/core'\r\nimport { _resetIdCounter } from '@pyreon/core/internal'\r\n\r\nh('a')\r\n`,
      byHand: [],
    })
  })

  it('leaves a file alone when a rewrite would delete a comment, whichever codemod it is', () => {
    const drop: Codemod = { ...internalExportsSubpath, transform: (s) => s.replace(/\/\/[^\n]*/, '') }
    expect(applyCodemod(drop, 'a() // keep me\n', 'a.ts')).toEqual({
      next: null,
      byHand: [{ line: 1, message: `the rewrite would delete the comment \`// keep me\`. ${drop.description}` }],
    })
    // Two equal comments: deleting one is still a loss.
    expect(applyCodemod(drop, 'a()\n// same\na()\n// same\n', 'a.ts')).toEqual({
      next: null,
      byHand: [{ line: 2, message: `the rewrite would delete the comment \`// same\`. ${drop.description}` }],
    })
    // Any script counts, not only ASCII letters.
    for (const text of ['// 削除しないでください', '// не удалять', '// ⚠️']) {
      expect(applyCodemod({ ...drop, transform: (s) => s.replace(text, '') }, `a() ${text}\n`, 'a.ts')).toMatchObject({ next: null, byHand: [{ line: 1 }] })
    }
    const url: Codemod = { ...internalExportsSubpath, transform: (s) => s.replace('https://old.dev', 'https://new.dev') }
    expect(applyCodemod(url, `// note\nconst a = <a>https://old.dev</a>\n`, 'a.tsx')).toEqual({
      next: `// note\nconst a = <a>https://new.dev</a>\n`,
      byHand: [],
    })
  })

  it('leaves a file alone when the rewrite would not parse', () => {
    const cut: Codemod = { ...internalExportsSubpath, transform: (s) => s.replace('})', '') }
    expect(applyCodemod(cut, 'zero({ a: 1 })\n', 'a.ts')).toEqual({ next: null, byHand: [{ line: 1, message: `the rewritten file would not parse. ${cut.description}` }] })
  })

  // Like the TypeScript parser, it does not see the second side of a conflict.
  const seen = (s: string): string => s.replaceAll(/^={7}\n[^]*?^>{7}/gm, '')
  const renameA: Codemod = { ...internalExportsSubpath, transform: (s) => (/\ba\(/.test(seen(s)) ? s.replaceAll('a(', 'b(') : null) }
  const conflict = (ours: string, theirs: string, base = ''): string => `one()\n<<<<<<< HEAD\n${ours}\n${base}=======\n${theirs}\n>>>>>>> topic\n`

  it.each([
    ['a merge conflict', conflict('a(1)', 'a(2)'), 2, 'Merge conflict marker encountered'],
    ['a merge conflict with the old name on the second side only', conflict('x(1)', 'a(2)'), 2, 'Merge conflict marker encountered'],
    ['a merge conflict that shows the common text too', conflict('x(1)', 'a(2)', '||||||| base\ny()\n'), 2, 'Merge conflict marker encountered'],
    ['another syntax error', 'one()\na((\n', 2, 'Expression expected'],
  ])('leaves a file alone that does not parse before, and says where: %s', (_, source, line, why) => {
    expect(applyCodemod(renameA, source, 'a.ts')).toEqual({
      next: null,
      byHand: [{ line, message: `the file does not parse (${why}), so it stays as it is. Repair it, then do this by hand: ${renameA.description}` }],
    })
  })

  it('says nothing about a file that does not parse when the codemod has nothing to do in it', () => {
    expect(applyCodemod(renameA, conflict('x(1)', 'y(2)'), 'a.ts')).toEqual({ next: null, byHand: [] })
  })

  it.each(['a.d.ts', 'a.d.mts', 'a.d.cts', 'a.d.css.ts', 'src/a.b.d.ts'])('migrates the declaration file %s', (path) => {
    const source = `import { _resetIdCounter, h } from '@pyreon/core'\nexport declare const a: typeof h\n`
    expect(applyCodemod(internalExportsSubpath, source, path)).toEqual({
      next: `import { h } from '@pyreon/core'\nimport { _resetIdCounter } from '@pyreon/core/internal'\nexport declare const a: typeof h\n`,
      byHand: [],
    })
    const cut: Codemod = { ...internalExportsSubpath, transform: (s) => s.replace('}', '') }
    expect(applyCodemod(cut, source, path)).toEqual({ next: null, byHand: [{ line: 1, message: `the rewritten file would not parse. ${cut.description}` }] })
  })

  it('reports an exception for its file only, but not a missing TypeScript', () => {
    const broken = (err: Error): Codemod => ({
      ...internalExportsSubpath,
      transform: () => {
        throw err
      },
    })
    expect(applyCodemod(broken(new TypeError('boom\nat x')), 'a\n', 'a.ts')).toEqual({ next: null, byHand: [{ line: 1, message: 'the codemod failed: boom' }] })
    expect(() => applyCodemod(broken(new TypeScriptMissing('install it')), 'a\n', 'a.ts')).toThrow('install it')
  })

  it('gives neither a source nor a note when there is nothing to do', () => {
    for (const cm of CODEMODS) expect('transform' in cm ? applyCodemod(cm, '// a\r\nexport const a = 1\r\n', 'vite.config.ts') : UNCHANGED).toEqual(UNCHANGED)
  })
})

describe('the line of a note', () => {
  const before = lines('import { a } from "a"', '', 'export function A() {', '  return a()', '}', '', 'export function B() {', '  return b()', '}')

  it.each([
    ['nothing changed', before, 8, 8],
    ['a line was added above', `import { b } from "b"\n${before}`, 8, 9],
    ['a line was taken out above', before.slice(before.indexOf('\n') + 1), 8, 7],
    ['the line itself was rewritten', before.replace('return b()', 'return b.pending()'), 8, 8],
    ['the line was rewritten and one was added above', `import { b } from "b"\n${before.replace('return b()', 'return b.pending()')}`, 8, 9],
    ['a block was added between two that end alike', before.replace('export function B', 'function C() {\n}\n\nexport function B'), 8, 11],
    ['the line endings changed', before.replaceAll('\n', '\r\n'), 8, 8],
    ['the rest of the file is gone', 'export {}', 8, 1],
  ])('%s', (_, after, line, expected) => {
    expect(sameLine(before, line, after)).toBe(expected)
  })
})

describe('zero-remove-vite-option on one line', () => {
  it.each([
    [`zero({ vite: {}, mode: 'ssr' })`, { mode: 'ssr' }],
    [`zero({ mode: 'ssr', vite: { a: 1 } })`, { mode: 'ssr' }],
    [`zero({ vite: {}, /* note */ mode: 'ssr' })`, { mode: 'ssr' }],
    [`zero({\n  vite: {}, // note\n  mode: 'ssr',\n})`, { mode: 'ssr' }],
  ])('%s keeps the other options', (source, options) => {
    const applied = applyCodemod(zeroRemoveViteOption, `${source}\n`, 'vite.config.ts')
    if (applied.next === null) throw new Error(JSON.stringify(applied))
    expect(new Function('zero', `return ${applied.next}`)((o: unknown) => o)).toEqual(options)
  })
})

describe('adding an import', () => {
  const add = (source: string) => applyCodemod(routerServerLoaderFunctions, source, 'a.ts')
  const CALL = `await router.runServerLoaders('/a')\n`
  const NEW = `import { runServerLoaders } from '@pyreon/router'\n`
  const DONE = `await runServerLoaders(router, '/a')\n`
  const load = `const { router } = await import('@pyreon/zero')\n`

  it('goes below a shebang, a header and a directive', () => {
    expect(add(`#!/usr/bin/env node\n${load}${CALL}`)).toEqual({ next: `#!/usr/bin/env node\n${NEW}${load}${DONE}`, byHand: [] })
    expect(add(`// @ts-check\n${load}${CALL}`)).toEqual({ next: `// @ts-check\n${NEW}${load}${DONE}`, byHand: [] })
    expect(add(`/* licence */\n\n// loads\n${load}${CALL}`)).toEqual({ next: `/* licence */\n${NEW}\n// loads\n${load}${DONE}`, byHand: [] })
    expect(add(`'use strict' // why\n${load}${CALL}`)).toEqual({ next: `'use strict' // why\n${NEW}${load}${DONE}`, byHand: [] })
  })

  it('goes below a directive for the whole file, even right above the first statement', () => {
    for (const header of ['/* eslint-disable */', '/* oxlint-disable no-console */', '// deno-lint-ignore-file']) {
      expect(add(`${header}\n${load}${CALL}`)).toEqual({ next: `${header}\n${NEW}${load}${DONE}`, byHand: [] })
    }
    expect(add(`/* eslint-disable */ ${load}${CALL}`)).toEqual({ next: `/* eslint-disable */${NEW} ${load}${DONE}`, byHand: [] })
    // One for the next line stays with that line.
    expect(add(`// eslint-disable-next-line x\n${load}${CALL}`)).toEqual({
      next: `${NEW}// eslint-disable-next-line x\n${load}${DONE}`,
      byHand: [],
    })
  })

  it('goes below a header right under a shebang, and keeps a byte order mark first', () => {
    const shebang = '#!/usr/bin/env node\n'
    for (const top of [`${shebang}// @ts-check\n`, `${shebang}/* eslint-disable */\n`, `\uFEFF${shebang}`, `\uFEFF${shebang}// @ts-check\n`, '\uFEFF// @ts-check\n', '\uFEFF']) {
      expect(add(`${top}${load}${CALL}`), JSON.stringify(top)).toEqual({ next: `${top}${NEW}${load}${DONE}`, byHand: [] })
    }
    // A comment under the shebang that is about the first statement stays with it.
    expect(add(`${shebang}// loads\n${load}${CALL}`)).toEqual({ next: `${shebang}${NEW}// loads\n${load}${DONE}`, byHand: [] })
  })

  it('goes after a comment that ends the last import, and before code on its line', () => {
    expect(add(`import { router } from '@pyreon/zero' // the app's\n${CALL}`)).toEqual({
      next: `import { router } from '@pyreon/zero' // the app's\n${NEW}${DONE}`,
      byHand: [],
    })
    expect(add(`import { router } from '@pyreon/zero'; ${CALL}`)).toEqual({
      next: `import { router } from '@pyreon/zero';\n${NEW}${DONE}`,
      byHand: [],
    })
  })

  it('adds a name after the comment of the last one', () => {
    expect(add(`import {\n  router, // the app's\n} from '@pyreon/router'\n${CALL}`)).toEqual({
      next: `import {\n  router, // the app's\n  runServerLoaders,\n} from '@pyreon/router'\n${DONE}`,
      byHand: [],
    })
    expect(add(`import { router /* the app's */ } from '@pyreon/router'\n${CALL}`)).toEqual({
      next: `import { router, /* the app's */ runServerLoaders } from '@pyreon/router'\n${DONE}`,
      byHand: [],
    })
    const tabs = `import {\n  createRouter // make\n} from '@pyreon/router'\ncreateRouter({ tabs: [] })\n`
    expect(applyCodemod(routerTabsFunction, tabs, 'a.ts')).toEqual({
      next: `import {\n  createRouter, // make\n  routerTabs\n} from '@pyreon/router'\ncreateRouter({ tabs: routerTabs([]) })\n`,
      byHand: [],
    })
  })
})

describe('pyreon upgrade', () => {
  let dir: string | undefined
  afterEach(() => {
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true })
    vi.restoreAllMocks()
  })

  it('names the files it left alone, and does not write them', () => {
    dir = mkdtempSync(join(tmpdir(), 'pyreon-upgrade-by-hand-'))
    mkdirSync(join(dir, 'src'))
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ dependencies: { '@pyreon/form': '0.54.0' } }))
    const source = lines(
      "import { field, useForm } from '@pyreon/form'",
      'export const form = useForm({',
      '  fields: [',
      '    // the address we bill',
      "    field('email', ''),",
      '  ],',
      '})',
    )
    // Without the comment this file is migrated, so the comment is what stops it.
    expect(formUseFormFields.transform(source, 'a.ts')).not.toBeNull()
    writeFileSync(join(dir, 'src', 'a.ts'), source)
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    expect(upgrade({ cwd: dir, to: '0.55.0', write: true })).toBe(2)
    expect(readFileSync(join(dir, 'src', 'a.ts'), 'utf8')).toBe(source)
    const printed = log.mock.calls.map((c) => String(c[0])).join('\n')
    expect(printed).toContain('by hand: the codemods leave this place to you')
    expect(printed).toContain('the versions are raised now')
    expect(printed).toContain('src/a.ts:4: the rewrite would delete the comment `// the address we bill`. ')
    log.mockClear()
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ dependencies: { '@pyreon/form': '0.54.0' } }))
    expect(upgrade({ cwd: dir, to: '0.55.0', json: true })).toBe(2)
    const report = JSON.parse(String(log.mock.calls[0]?.[0])) as { codemods: { id: string; byHand: unknown }[] }
    expect(report.codemods.find((r) => r.id === 'form-use-form-fields')?.byHand).toEqual([
      { path: 'src/a.ts', line: 4, message: expect.stringMatching(/^the rewrite would delete the comment `\/\/ the address we bill`/) },
    ])
  })

  it('goes on after a codemod fails on one file, writes the others and exits with 2', () => {
    dir = mkdtempSync(join(tmpdir(), 'pyreon-upgrade-failure-'))
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ dependencies: { '@pyreon/core': '0.54.0' } }))
    const source = `import { _resetIdCounter } from '@pyreon/core'\n`
    writeFileSync(join(dir, 'a.ts'), source)
    writeFileSync(join(dir, 'b.ts'), source)
    const { transform } = internalExportsSubpath
    vi.spyOn(internalExportsSubpath, 'transform').mockImplementation((s, path) => {
      if (path === 'a.ts') throw new Error('boom')
      return transform(s, path)
    })
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    expect(upgrade({ cwd: dir, to: '0.55.0', write: true })).toBe(2)
    expect(readFileSync(join(dir, 'a.ts'), 'utf8')).toBe(source)
    expect(readFileSync(join(dir, 'b.ts'), 'utf8')).toContain('@pyreon/core/internal')
    expect(readFileSync(join(dir, 'package.json'), 'utf8')).toContain('0.55.0')
    expect(log.mock.calls.map((c) => String(c[0])).join('\n')).toContain('a.ts:1: the codemod failed: boom')
  })
})
