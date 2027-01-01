import { dirname, join, resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

// A library's component often has no written return type. TypeScript then has to
// name `VNode` by a path a user can import. When nothing in the library imports
// `@pyreon/core`, the only files it knows from there are the JSX runtimes.

const REPO = resolve(import.meta.dirname, '../../../../..')
const PRESET = join(REPO, 'packages/tools/typescript/lib.json')
const COMPONENT = join(import.meta.dirname, 'virtual-library/hello.tsx')

const SOURCE = `export function Hello(props: { name: string }) {
  return <p>Hello {props.name}</p>
}
`

/** Runs `tsc` with the published `lib` preset on a file that exists in memory only and holds `code`. */
function writeDeclaration(
  jsx: ts.JsxEmit,
  runtime: string,
  code = SOURCE,
): { text: string; messages: string[]; exported: string[] } {
  const preset = ts.parseJsonConfigFileContent(
    ts.readConfigFile(PRESET, ts.sys.readFile).config,
    ts.sys,
    dirname(PRESET),
  )
  const options: ts.CompilerOptions = {
    ...preset.options,
    jsx,
    customConditions: ['bun'],
    emitDeclarationOnly: true,
    declarationMap: false,
    types: [],
  }
  const host = ts.createCompilerHost(options)
  const { fileExists, getSourceFile } = host
  host.fileExists = (file) => file === COMPONENT || fileExists(file)
  host.getSourceFile = (file, ...rest) =>
    file === COMPONENT
      ? ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true)
      : getSourceFile(file, ...rest)

  const program = ts.createProgram([COMPONENT], options, host)
  const component = program.getSourceFile(COMPONENT)
  let text = ''
  const emitted = program.emit(component, (_file, content) => (text += content))
  const messages = [...program.getSemanticDiagnostics(component), ...emitted.diagnostics].map((d) =>
    ts.flattenDiagnosticMessageText(d.messageText, '\n'),
  )

  const checker = program.getTypeChecker()
  const source = program
    .getSourceFiles()
    .find((file) => file.fileName.endsWith(`/core/core/src/${runtime}.ts`))
  const module = source && checker.getSymbolAtLocation(source)
  const exported = module ? checker.getExportsOfModule(module).map((symbol) => symbol.name) : []

  return { text, messages, exported }
}

describe('declarations of a component without a written return type', () => {
  it.each([
    ['react-jsx', ts.JsxEmit.ReactJSX, 'jsx-runtime'],
    ['react-jsxdev', ts.JsxEmit.ReactJSXDev, 'jsx-dev-runtime'],
  ])(
    'jsx: %s names the type by a path of the package',
    (_name, jsx, runtime) => {
      const { text, messages, exported } = writeDeclaration(jsx, runtime)

      expect(messages).toEqual([])
      expect(text).toMatch(/\): import\("@pyreon\/core\/jsx-(dev-)?runtime"\)\.VNode;/)
      // The published type files of the two runtimes do not import each other,
      // so each one has to export the type itself.
      expect(exported).toContain('VNode')
    },
    60_000,
  )
})

describe('declarations of a component that hands on the props of a tag', () => {
  // TypeScript has to name the type of the props, and a type that the JSX runtime does not export has no name.
  const handedOn = ['div', 'span', 'p', 'h1']
    .map((tag) => `export const ${tag}Props = (props: JSX.IntrinsicElements['${tag}']) => props\n`)
    .join('')
  const importsTheCore = `import { splitProps } from '@pyreon/core'\nexport const split = splitProps\n`

  it.each([
    ['react-jsx', 'imports nothing from the core', ts.JsxEmit.ReactJSX, 'jsx-runtime', ''],
    ['react-jsxdev', 'imports from the core', ts.JsxEmit.ReactJSXDev, 'jsx-dev-runtime', importsTheCore],
  ])(
    'jsx: %s names them in a library that %s',
    (_name, _library, jsx, runtime, imports) => {
      const { messages, exported } = writeDeclaration(jsx, runtime, imports + SOURCE + handedOn)

      expect(messages).toEqual([])
      // As for `VNode` above: only the published type files show that a runtime lacks the name.
      expect(exported).toContain('HtmlAttributesOf')
    },
    60_000,
  )
})
