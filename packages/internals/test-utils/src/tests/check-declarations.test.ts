// The published-declarations gate: which packages a `.d.ts` imports, and which
// of those the package failed to declare.
//
// An undeclared import in a declaration file is silent for a consumer: under
// the default `skipLibCheck: true` TypeScript does not report the unresolvable
// module and the type becomes `any`. `@pyreon/feature` shipped
// `import("@tanstack/table-core")` that way (a package only `@pyreon/table`
// declares), and `@pyreon/document-primitives` shipped `import("@pyreon/ui-core")`.
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  ambientEntries,
  ambientModules,
  ambientProblems,
  declarationImports,
  entriesWithoutModules,
  exampleProblems,
  firstExample,
  jsxConsumer,
  jsxProblems,
  jsxRuntimes,
  missingEntries,
  packageOf,
  repeatedClasses,
  strayEntries,
  strictCompile,
  strictFix,
  typesEntries,
  undeclaredImports,
  unpublishedEntries,
} from '../../../../../scripts/check-declarations'

describe('declarationImports', () => {
  it('finds every import form the declaration emitter writes', () => {
    const src = [
      `import { a } from "@scope/one";`,
      `import type { B } from '@scope/two/sub';`,
      `export { c } from "three";`,
      `export * from 'four/deep/path';`,
      `import "five";`,
      `declare const x: import("@tanstack/table-core").TableFeature;`,
    ].join('\n')
    expect([...declarationImports(src)].sort()).toEqual([
      '@scope/one',
      '@scope/two',
      '@tanstack/table-core',
      'five',
      'four',
      'three',
    ])
  })

  it('ignores relative, node: and builtin specifiers', () => {
    const src = `import { a } from './chunk';\nimport { b } from 'node:fs';\nimport { c } from 'path';`
    expect([...declarationImports(src)]).toEqual([])
  })

  it('ignores specifier-shaped PROSE inside comments', () => {
    // Real doc comments in the shipped declarations read like this.
    const src = `/**\n * falls back to the default from 'no config' when absent\n */\n// see import("fake-pkg")\nexport {}`
    expect([...declarationImports(src)]).toEqual([])
  })
})

describe('packageOf', () => {
  it('reduces a deep specifier to its package', () => {
    expect(packageOf('@pyreon/atlas/ui')).toBe('@pyreon/atlas')
    expect(packageOf('lodash/fp/map')).toBe('lodash')
    expect(packageOf('./x')).toBeNull()
    expect(packageOf('node:path')).toBeNull()
  })
})

describe('undeclaredImports', () => {
  const pkg = {
    name: '@pyreon/feature',
    dependencies: { '@pyreon/table': 'workspace:^' },
    peerDependencies: { '@pyreon/core': 'workspace:^' },
  }

  it('flags a package reached only through a dependency', () => {
    expect(undeclaredImports(pkg, ['@pyreon/table', '@tanstack/table-core'])).toEqual([
      '@tanstack/table-core',
    ])
  })

  it('accepts dependencies, peers, and the package itself', () => {
    expect(undeclaredImports(pkg, ['@pyreon/table', '@pyreon/core', '@pyreon/feature'])).toEqual([])
  })
})

describe('typesEntries', () => {
  it('collects the top-level types and every nested exports condition', () => {
    const entries = typesEntries({
      name: 'x',
      types: './lib/types/index.d.ts',
      exports: {
        '.': { bun: './src/index.ts', import: './lib/index.js', types: './lib/types/index.d.ts' },
        './ui': { import: { types: './lib/types/ui.d.ts', default: './lib/ui.js' } },
        './package.json': './package.json',
      },
    })
    expect(entries).toEqual(['./lib/types/index.d.ts', './lib/types/ui.d.ts'])
  })

  it('collects an entry that is a declaration file itself', () => {
    expect(
      typesEntries({ name: 'x', exports: { './image-types': './types/image-types.d.ts' } }),
    ).toEqual(['./types/image-types.d.ts'])
  })
})

describe('unpublishedEntries', () => {
  const exports = { './image-types': './types/image-types.d.ts', './own': './src/own.d.ts' }

  it('names an entry outside of "files", and one in src, which publishing drops', () => {
    expect(unpublishedEntries({ name: 'x', exports, files: ['lib', 'src'] })).toEqual([
      './src/own.d.ts',
      './types/image-types.d.ts',
    ])
    expect(unpublishedEntries({ name: 'x', exports, files: ['lib', 'types', 'src'] })).toEqual([
      './src/own.d.ts',
    ])
  })

  // Every row is what `npm pack --dry-run` does with these two files.
  it.each([
    [['lib', '!types'], ['./lib/types/a.d.ts', './types/b.d.ts']],
    [['lib', 'types', '!types'], ['./lib/types/a.d.ts', './types/b.d.ts']],
    [['!types', 'lib', 'types'], []],
    [['lib', 'types', '!types/b.d.ts'], ['./types/b.d.ts']],
    [['lib', 'types', '!**/*.d.ts'], ['./lib/types/a.d.ts', './types/b.d.ts']],
    [['./lib/', 'types/*.d.ts', '!lib/analysis'], []],
  ])('reads %j the way npm does', (files, left) => {
    const entries = { '.': { types: './lib/types/a.d.ts' }, './b': './types/b.d.ts' }
    expect(unpublishedEntries({ name: 'x', exports: entries, files })).toEqual(left)
  })
})

describe('one declaration for a class', () => {
  const types = (...files: string[]) => ({ name: 'x', exports: Object.fromEntries(files.map((file, i) => [`./${i}`, { import: './lib/a.js', types: file }])) })

  it('names an entry whose types are not in the folder of the others', () => {
    expect(strayEntries(types('./lib/types/index.d.ts', './lib/json-schema.d.ts'))).toEqual(['./lib/json-schema.d.ts'])
  })

  it('accepts a folder below, a file written by hand, and a package with all types in lib', () => {
    expect(strayEntries(types('./lib/types/index.d.ts', './lib/types/units/core.d.ts', './types/image-types.d.ts'))).toEqual([])
    expect(strayEntries(types('./lib/index.d.ts', './lib/form.d.ts'))).toEqual([])
  })

  const schema = (member: string) => `export declare abstract class Schema<T> implements Base<T> {\n  /** } */\n  ${member}\n}\n`
  const inBoth = (member: string) => repeatedClasses(['a.d.ts', 'b.d.ts'].map((file) => ({ file, source: schema(member) })))

  it('names a class with private members in two files', () => {
    for (const member of ['private _compiled?;', 'protected parse(): T;', '#private;']) expect(inBoth(member), member).toEqual([{ name: 'Schema', files: ['a.d.ts', 'b.d.ts'] }])
  })

  it('accepts one without them, whose copies are the same type, and one that is only imported', () => {
    expect(inBoth('parse(): T;')).toEqual([])
    const importing = { file: 'b.d.ts', source: 'import { Schema } from "./a";\nexport { Schema };\n' }
    expect(repeatedClasses([{ file: 'a.d.ts', source: schema('private _compiled?;') }, importing])).toEqual([])
  })
})

describe('ambientModules', () => {
  const image =
    "declare module '*.jpg?optimize' {\n  const image: { width: number }\n  export default image\n}\n"

  it('names the modules of a file that only declares modules', () => {
    expect(ambientModules(`/** Images. */\n${image}declare module 'virtual:x';\n`)).toEqual([
      '*.jpg?optimize',
      'virtual:x',
    ])
  })

  it('still counts a file that `export {}` turned into a module', () => {
    expect(ambientModules(`${image}export {};`)).toEqual(['*.jpg?optimize'])
  })

  it('leaves out augmentations next to other code, and files without a module', () => {
    expect(ambientModules(`import 'vitest'\n${image}`)).toBeNull()
    expect(ambientModules(`${image}export declare const x: number`)).toBeNull()
    expect(ambientModules('export {}')).toBeNull()
  })
})

describe('entries of a package on disk', () => {
  /** Runs `use` with the package `x`, whose files are `files`. */
  function withPackage<T>(
    exports: Record<string, unknown>,
    files: Record<string, string>,
    use: (packages: Parameters<typeof ambientEntries>[0]) => T,
  ): T {
    const dir = mkdtempSync(join(tmpdir(), 'entries-fixture-'))
    try {
      mkdirSync(join(dir, 'types'))
      for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content)

      return use([{ dir, pkg: { name: 'x', exports } }])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
  const image = "declare module '*.jpg?optimize' {\n  const image: { width: number }\n  export default image\n}\n"
  const entry = { './image-types': './types/image-types.d.ts' }
  const without = (source: string, exports: Record<string, unknown> = entry) =>
    withPackage(exports, { 'types/image-types.d.ts': source }, (packages) =>
      entriesWithoutModules(packages, ambientEntries(packages)),
    )

  it('names a file that does not exist', () => {
    const code = { '.': { import: './lib/index.js', types: './lib/index.d.ts' } }
    expect(
      withPackage({ ...entry, ...code }, { 'types/image-types.d.ts': image }, ([one]) => missingEntries(one!.dir, one!.pkg)),
    ).toEqual(['./lib/index.d.ts'])
  })

  it('names an entry that an import or export turned into a module', () => {
    const [problem] = without(`import type { Image } from 'x/image-plugin'\n${image}`)
    expect(problem).toContain('x/image-types')
    expect(problem).toContain('./types/image-types.d.ts')
    expect(without(`${image}export declare const x: number\n`)).toHaveLength(1)
    expect(without('export interface Image {}\n')).toHaveLength(1)
  })

  it('reads a `types` condition without code beside it the same way', () => {
    const types = './types/image-types.d.ts'
    const source = `import type { Image } from 'x/image-plugin'\n${image}`
    expect(without(source, { './image-types': { types } })).toHaveLength(1)
    expect(without(image, { './image-types': { types } })).toEqual([])
    // With code beside it, the file is the declaration of that code.
    expect(without(source, { './image-types': { types, import: './lib/index.js' } })).toEqual([])
  })

  it('accepts modules, and an extension of the global scope', () => {
    expect(without(image)).toEqual([])
    expect(without('declare global {\n  interface ImportMeta { main?: boolean }\n}\nexport {}\n')).toEqual([])
  })
})

describe('strictFix', () => {
  const root = resolve(import.meta.dirname, '../../../../..')

  /** The strict compile of one built declaration file. */
  function compile(source: string): { ok: boolean; output: string } {
    const dir = mkdtempSync(join(tmpdir(), 'strict-fixture-'))
    try {
      writeFileSync(join(dir, 'index.d.ts'), source)

      return strictCompile(root, [join(dir, 'index.d.ts')])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  // What the build made of `namespace JSX { type HTMLAttributes<T> = Props.HTMLAttributes<T> }`
  // when it put the module `Props` into the same file.
  it('says that a name under JSX points at itself', () => {
    const { ok, output } = compile(
      'interface HTMLAttributes<T> { title?: T }\n' +
        'declare namespace JSX { type HTMLAttributes<T> = HTMLAttributes<T> }\n' +
        'export { type HTMLAttributes, JSX }\n',
    )
    expect(ok).toBe(false)
    expect(strictFix(output)).toContain('`HTMLAttributes` points at itself')
    expect(strictFix(output)).toContain('`export type { HTMLAttributes }`')
  }, 60_000)

  it('accepts a namespace that exports the name from outside again', () => {
    const { ok, output } = compile(
      'interface HTMLAttributes<T> { title?: T }\n' +
        'declare namespace JSX { export type Element = object; export type { HTMLAttributes } }\n' +
        'export { type HTMLAttributes, JSX }\n',
    )
    expect(output).toBe('')
    expect(ok).toBe(true)
  }, 60_000)

  it('says nothing about it for another error', () => {
    const { output } = compile('export declare const value: Missing\n')
    expect(output).toContain('TS2304')
    expect(strictFix(output)).not.toContain('points at itself')
  }, 60_000)
})

describe('ambientProblems', () => {
  const root = resolve(import.meta.dirname, '../../../../..')

  /**
   * The package `x` with one entry, checked the way the gate does it. With
   * `pointer`, a package `y` that depends on `x` has an entry with that content.
   */
  function check(source: string, pointer?: string): string[] {
    const dir = mkdtempSync(join(tmpdir(), 'ambient-fixture-'))
    const exports = { './entry': './types/entry.d.ts' }
    const add = (name: string, content: string) => {
      mkdirSync(join(dir, name, 'types'), { recursive: true })
      writeFileSync(join(dir, name, 'types/entry.d.ts'), content)
      writeFileSync(join(dir, name, 'package.json'), JSON.stringify({ name, exports }))

      return { dir: join(dir, name), pkg: { name, exports } }
    }
    try {
      const packages = [add('x', source)]
      if (pointer !== undefined) {
        packages.push(add('y', pointer))
        mkdirSync(join(dir, 'y/node_modules'))
        symlinkSync(join(dir, 'x'), join(dir, 'y/node_modules/x'))
      }

      return ambientProblems(root, packages, ambientEntries(packages))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
  const image =
    "declare module '*.jpg?optimize' {\n  const image: { width: number }\n  export default image\n}\n"

  it('accepts a declaration that gives an app its types', () => {
    expect(check(image)).toEqual([])
  }, 60_000)

  it('reports a file that ends with `export {}`', () => {
    const [problem] = check(`${image}export {};\n`)
    expect(problem).toContain('x/entry')
    expect(problem).toContain("Cannot find module './file.jpg?optimize'")
  }, 60_000)

  it('reports a module whose type is any', () => {
    const [problem] = check(image.replace('{ width: number }', "import('missing').Image"))
    expect(problem).toContain('x/entry')
    expect(problem).toContain('the module *.jpg?optimize has the type any')
  }, 60_000)

  it('follows an entry that only references another one, and checks it alone', () => {
    const pointer = '/// <reference types="x/entry" />\n'
    expect(check(image, pointer)).toEqual([])

    const problems = check(`${image}export {};\n`, pointer)
    expect(problems).toHaveLength(2)
    expect(problems[1]).toContain('y/entry')
  }, 120_000)
})

describe('jsxProblems', () => {
  const root = resolve(import.meta.dirname, '../../../../..')

  /** A package with a JSX runtime whose namespace has `members`, checked the way the gate does it. */
  function check(members: string): string[] {
    const dir = mkdtempSync(join(tmpdir(), 'jsx-fixture-'))
    const pkg = { name: 'layer', exports: { './jsx-runtime': { types: './jsx-runtime.d.ts' } } }
    try {
      writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg))
      writeFileSync(
        join(dir, 'jsx-runtime.d.ts'),
        [
          'type Tags = string | ((props: any) => unknown)',
          'interface Elements { b: { children?: unknown }; div: { id?: string; children?: unknown } }',
          `declare namespace names { ${members} }`,
          'export { type names as JSX }',
          'export declare function jsx(type: unknown, props: unknown): unknown',
          'export declare const jsxs: typeof jsx',
        ].join('\n'),
      )

      return jsxProblems(root, [{ dir, pkg }], jsxRuntimes([{ pkg }]))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  it('accepts a namespace that declares the type of the tags', () => {
    expect(check('export type ElementType = Tags; export interface IntrinsicElements extends Elements {}')).toEqual([])
  }, 60_000)

  // What the build makes of `export type * as JSX from './names'`.
  it('reports a namespace that only exports it, with which TypeScript crashes', () => {
    const [problem] = check('export { Tags as ElementType, Elements as IntrinsicElements }')
    expect(problem).toContain('layer')
    expect(problem).toContain('TypeScript crashes: TypeError')
  }, 60_000)

  it('reports elements without types', () => {
    const [problem] = check('export type ElementType = Tags; export interface IntrinsicElements { [tag: string]: any }')
    expect(problem).toContain("Unused '@ts-expect-error' directive")
  }, 60_000)

  it('asks for the defaults of a class where a layer has classes', () => {
    expect(jsxConsumer('@pyreon/react-compat')).toContain('static defaultProps')
    expect(jsxConsumer('@pyreon/preact-compat')).toContain('static defaultProps')
    expect(jsxConsumer('@pyreon/solid-compat')).not.toContain('defaultProps')
  })
})

describe('exampleProblems', () => {
  const root = resolve(import.meta.dirname, '../../../../..')

  /** The package `ours` around `editor`. The package `starter` adds `toggleBold` to the editor for those who import it. */
  function check(declaration: string, readme: string): string[] {
    const dir = mkdtempSync(join(tmpdir(), 'example-fixture-'))
    const add = (at: string, name: string, content: string): void => {
      mkdirSync(join(dir, at), { recursive: true })
      writeFileSync(join(dir, at, 'package.json'), JSON.stringify({ name, types: './index.d.ts' }))
      writeFileSync(join(dir, at, 'index.d.ts'), content)
    }
    try {
      add('.', 'ours', declaration)
      add('node_modules/editor', 'editor', 'export interface Editor { undo(): void }\n')
      add('node_modules/starter', 'starter', "import type {} from 'editor'\ndeclare module 'editor' { interface Editor { toggleBold(): void } }\nexport interface Options { bold: boolean }\n")
      writeFileSync(join(dir, 'README.md'), readme)

      return exampleProblems(root, [{ dir, pkg: { name: 'ours' } }], ['ours'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
  const editor = "import type { Editor } from 'editor'\nexport declare const editor: Editor\n"
  const readme = "# ours\n\n```sh\nbun add ours\n```\n\n```tsx\nimport { editor } from 'ours'\n\neditor.toggleBold()\n```\n"

  it('reports a name of the library that an app does not get', () => {
    const [problem] = check(editor, readme)
    expect(problem).toContain('ours')
    expect(problem).toContain("Property 'toggleBold' does not exist on type 'Editor'")
  }, 60_000)

  it('accepts it when a declaration exports a type of the package that adds the name', () => {
    expect(check(`${editor}export type { Options } from 'starter'\n`, readme)).toEqual([])
  }, 60_000)

  it('reports a README without an example', () => {
    expect(firstExample('```sh\nbun add ours\n```\n')).toBeUndefined()
    expect(check(editor, '# ours\n')).toEqual(['  ours\n    has no example in its README.\n'])
  }, 60_000)

  it('reports a package of the list that is not there', () => {
    expect(exampleProblems(root, [], ['renamed'])).toEqual(['  renamed\n    was not checked: it has no built lib/, or no package has this name (see WITH_LIBRARY).\n'])
  })
})
