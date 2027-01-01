/**
 * A built-in method of a string, number or array that the file made (`trail.join('/')`)
 * cannot read a signal. In an attribute or a child of a DOM element it is a plain
 * value, read where the JSX stands. Every other call stays a live expression.
 */
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { transformJSX_JS } from '../jsx'

type Transform = (source: string, ssr: boolean, ssrTemplate?: boolean) => string

const backends: [string, Transform][] = [
  ['JavaScript', (source, ssr, ssrTemplate = ssr) => transformJSX_JS(source, 'a.tsx', { ssr, ssrTemplate, templatizeComponentChildren: true }).code],
]

try {
  const native = createRequire(import.meta.url)('../../native/pyreon-compiler.node') as {
    transformJsx: (source: string, filename: string, ssr: boolean, ...rest: unknown[]) => { code: string }
  }
  backends.push(['Rust', (source, ssr, ssrTemplate = ssr) => native.transformJsx(source, 'a.tsx', ssr, null, null, null, ssrTemplate, true).code])
} catch {
  // The JavaScript backend runs without the optional addon; Rust runs when built.
}

/** What declares the value, and the expression in the JSX. */
type Case = [label: string, before: string, expression: string]

const PLAIN: Case[] = [
  ['an array', 'const a = []', "a.join('/')"],
  ['an array with a type', 'const a = [] as string[]', "a!.join('/')"],
  ['an array that is replaced', 'let a = []; a = [...a, x]; a = a.slice(1)', "a.join('/')"],
  ['a string that grows', "let a = ''; a += '/' + x", 'a.slice(1)'],
  ['a number', 'let a = 0; a++', 'a.toFixed(2)'],
  ['a template string', 'const a = `${x} y`', 'a.toUpperCase()'],
  ['one of two', "const b = ''; const a = x ? b : 'c'", 'a.trim()'],
  ['one after the other', 'const a = []', "a.slice(0, -1).join('/')"],
  ['an entry', 'const a = []', 'a.at(-1)'],
  ['its own length', 'const a = []', "a.slice(a.length - 1).join('')"],
  ['two names for each other', "let a = '', b = a; a = b; b = a", 'a.trim()'],
  ['a literal', '', "['a', x].join(' ')"],
]

const LIVE: Case[] = [
  ['a parameter of the same name', 'const f = (a) => a; const a = []', "a.join('/')"],
  ['an import of the same name', 'const imported = []', "imported.join('/')"],
  ['a value from a call', 'let a = []; a = load()', "a.join('/')"],
  ['a value that a pattern writes', "let a = ''; ({ a } = x)", 'a.trim()'],
  ['a value that a loop writes', "let a = ''; for (a of x) f()", 'a.trim()'],
  ['a value from ??=', "let a = ''; a ??= load()", 'a.trim()'],
  ['a method of an entry', 'const a = []', 'a.at(0).trim()'],
  ['a function in the call', 'const a = []', 'a.join(() => 1)'],
  ['a call in the call', 'const a = []', 'a.includes(x())'],
  ['a property in the call', 'const a = []', 'a.join(x.y)'],
  ['a property in the literal', '', "['a', x.y].join(' ')"],
  ['an object of the file', 'const a = { trim: () => x() }', 'a.trim()'],
  ['a method that is not built in', 'const a = []', 'a.total()'],
  ['a method by a computed name', 'const a = []', 'a[x]()'],
  ['optional', 'const a = []', "a?.join('/')"],
]

const imports = "import { imported } from './x'\n"

describe.each(backends)('built-in method calls (%s)', (_, transform) => {
  const compiled = (before: string, jsx: string, ssr = false) =>
    transform(`${imports}const App = () => { ${before}; const el = ${jsx}; return <div>{el}</div> }`, ssr)

  it.each(PLAIN)('a plain value: %s', (_label, before, expression) => {
    const taken = `))(${expression}, ${expression})`
    const jsx = `<p title={${expression}}>{${expression}}</p>`
    expect(compiled(before, jsx)).toContain(taken)
    expect(compiled(before, jsx, true)).toContain(`_ssrAttrGen("title", ${expression}), _escSole(${expression}))`)
    expect(compiled(before, jsx)).not.toMatch(/_bind|renderEffect|bindPolymorphicText/)
  })

  it.each(LIVE)('a live expression: %s', (_label, before, expression) => {
    expect(compiled(before, `<p>{${expression}}</p>`)).toMatch(/_bindText|bindPolymorphicText/)
    // The element is built where it stands, with its calls (`built-here.ts`), and nothing is handed to it.
    expect(compiled(before, `<p>{${expression}}</p>`, true)).toContain(`_ssr(["<p>", "</p>"], _escSole(_ssrRows(${expression})))`)
    expect(compiled(before, `<p>{${expression}}</p>`)).not.toContain('__v0')
  })

  it.each([
    ['nothing changes it', '', false],
    ['the code around it changes it', 'a.push(1)', false],
    ['a function changes it', 'const add = () => a.push(1)', true],
    ['it is given to another function', 'track(a)', true],
    ['it has a second name', 'const b = a', true],
  ])('without string templates the server reads it when the page is rendered, if %s', (_what, between, isLive) => {
    const source = `const App = () => { const a = []; ${between}; return <p title={a.join('/')}>{a.at(-1)}</p> }`
    const expected = isLive ? "<p title={() => a.join('/')}>{() => a.at(-1)}</p>" : "<p title={a.join('/')}>{a.at(-1)}</p>"
    expect(transform(source, true, false)).toContain(expected)
  })

  it('without string templates the server reads one of an exported list when the page is rendered', () => {
    expect(transform("export const a = []; const App = () => <p>{a.join('/')}</p>", true, false)).toContain("{() => a.join('/')}")
  })

  it('stays an accessor in a prop and a child of a component, and in a fragment', () => {
    const accessor = "() => a.join('/')"
    expect(compiled('const a = []', "<Card title={a.join('/')}/>")).toContain(`_rp(${accessor})`)
    expect(compiled('const a = []', "<Card>{a.join('/')}</Card>")).toContain(`{${accessor}}`)
    expect(compiled('const a = []', "<>{a.join('/')}</>")).toContain(`{${accessor}}`)
  })
})
