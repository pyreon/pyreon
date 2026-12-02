/**
 * What we hand to users (the create-zero templates, every docs code example,
 * the `pyreon add @pyreon/query` recipe) declares the app's `QueryClient` in
 * ONE shape: `defineQueryClient(() => new QueryClient())`, or a client created
 * per call / per component, or a browser-only (`mount`) snippet.
 *
 * Background (#4998): a server evaluates a module once for every request, so a
 * module-level client used to be one cache for all visitors. `@pyreon/query`'s
 * `QueryClient` is now request-scoped on the server, so a module-level one no
 * longer leaks; but a client built from `@tanstack/query-core` still would,
 * and the examples keep teaching the single shape the scaffold uses rather
 * than two.
 *
 * Read with the TypeScript parser, not a regex. A `new QueryClient(…)` is
 * rejected when it is:
 *   - at module scope (not inside any function), or
 *   - a lazy singleton — assigned (`=`, `??=`, `||=`) to a module-level binding
 *     inside a function — with no server guard (`isServer`, `typeof window`,
 *     `typeof document`) in that function.
 * Allowed: inside a component / function body, inside `defineQueryClient(() =>
 * new QueryClient())`, a guarded browser singleton, and browser-only examples
 * (a snippet that calls `mount(…)`, which only exists in a browser).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const ROOT = join(import.meta.dirname, '..', '..', '..', '..', '..')
const TEMPLATES = join(ROOT, 'packages', 'zero', 'create-zero', 'templates')
const DOCS = join(ROOT, 'docs', 'src', 'content', 'docs')
const RECIPES = join(ROOT, 'packages', 'tools', 'cli', 'src', 'add-recipes.ts')
const QUERY_README = join(ROOT, 'packages', 'fundamentals', 'query', 'README.md')

function files(dir: string, ext: RegExp): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules') continue
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...files(path, ext))
    else if (ext.test(name)) out.push(path)
  }

  return out
}

const isFunctionLike = (n: ts.Node): boolean =>
  ts.isFunctionDeclaration(n) ||
  ts.isFunctionExpression(n) ||
  ts.isArrowFunction(n) ||
  ts.isMethodDeclaration(n) ||
  ts.isConstructorDeclaration(n) ||
  ts.isGetAccessor(n) ||
  ts.isSetAccessor(n)

const SERVER_GUARD = /\bisServer\b|typeof\s+window\b|typeof\s+document\b/

const ASSIGNMENTS = new Set([
  ts.SyntaxKind.EqualsToken,
  ts.SyntaxKind.QuestionQuestionEqualsToken,
  ts.SyntaxKind.BarBarEqualsToken,
])

/** 1-based lines of every unsafe `new QueryClient` in `code`. */
function unsafeQueryClients(code: string, tsx = true): number[] {
  const sf = ts.createSourceFile('x.tsx', code, ts.ScriptTarget.Latest, true, tsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const moduleBindings = new Set<string>()
  for (const st of sf.statements) {
    if (!ts.isVariableStatement(st)) continue
    for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name)) moduleBindings.add(d.name.text)
  }
  let browserOnly = false
  const found: number[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'mount') {
      browserOnly = true
    }
    if (ts.isNewExpression(node) && node.expression.getText(sf) === 'QueryClient') {
      let fn: ts.Node | undefined
      let assignedTo: string | undefined
      for (let p: ts.Node | undefined = node.parent; p; p = p.parent) {
        if (
          assignedTo === undefined &&
          ts.isBinaryExpression(p) &&
          ASSIGNMENTS.has(p.operatorToken.kind) &&
          ts.isIdentifier(p.left)
        ) {
          assignedTo = p.left.text
        }
        if (isFunctionLike(p)) {
          fn = p
          break
        }
      }
      const unsafe =
        fn === undefined ||
        (assignedTo !== undefined && moduleBindings.has(assignedTo) && !SERVER_GUARD.test(fn.getText(sf)))
      if (unsafe) found.push(sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1)
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)

  return browserOnly ? [] : found
}

/** Fenced ts/tsx/js/jsx blocks of a Markdown file, with the line each starts on. */
function codeBlocks(md: string): { code: string; line: number }[] {
  const out: { code: string; line: number }[] = []
  const re = /^```(?:tsx?|jsx?|typescript)\b[^\n]*\n([\s\S]*?)^```/gm
  for (let m = re.exec(md); m; m = re.exec(md)) {
    out.push({ code: m[1]!, line: md.slice(0, m.index).split('\n').length + 1 })
  }

  return out
}

describe('the detector', () => {
  it('rejects a module-scope client and an unguarded lazy singleton', () => {
    expect(unsafeQueryClients('const c = new QueryClient()\n')).toEqual([1])
    expect(unsafeQueryClients('export const c = new QueryClient({ a: 1 })')).toEqual([1])
    expect(unsafeQueryClients('const c = wrap(new QueryClient())')).toEqual([1])
    expect(unsafeQueryClients('let c\nexport function get() {\n  c ??= new QueryClient()\n  return c\n}')).toEqual([3])
    expect(unsafeQueryClients('let c\nfunction get() { if (!c) c = new QueryClient(); return c }')).toEqual([2])
  })

  it('allows per-call, per-component, defineQueryClient, guarded singletons and browser-only code', () => {
    expect(unsafeQueryClients('function L() {\n  const c = new QueryClient()\n}')).toEqual([])
    expect(unsafeQueryClients('export const get = defineQueryClient(() => new QueryClient())')).toEqual([])
    expect(
      unsafeQueryClients(
        'let c\nfunction get() {\n  if (isServer) return new QueryClient()\n  c ??= new QueryClient()\n  return c\n}',
      ),
    ).toEqual([])
    expect(
      unsafeQueryClients("let c\nfunction get() { if (typeof window === 'undefined') return new QueryClient(); return (c ??= new QueryClient()) }"),
    ).toEqual([])
    expect(unsafeQueryClients('const c = new QueryClient()\nmount(<App />, el)')).toEqual([])
    expect(unsafeQueryClients('// const c = new QueryClient()\nconst s = "new QueryClient()"')).toEqual([])
    expect(unsafeQueryClients('const c = new QueryClientProvider()')).toEqual([])
  })
})

describe('no shared QueryClient in what users copy', () => {
  it('create-zero templates', () => {
    const sources = files(TEMPLATES, /\.(?:[cm]?[jt]sx?)$/)
    expect(sources.length, 'no template sources found — the path is wrong').toBeGreaterThan(10)
    let clients = 0
    const offenders: string[] = []
    for (const file of sources) {
      const code = readFileSync(file, 'utf8')
      clients += code.split('new QueryClient(').length - 1
      for (const line of unsafeQueryClients(code)) offenders.push(`${relative(TEMPLATES, file)}:${line}`)
    }
    expect(clients, 'the scan must have something to judge').toBeGreaterThanOrEqual(1)
    expect(offenders).toEqual([])
  })

  it('docs code examples and the query README', () => {
    const offenders: string[] = []
    let blocks = 0
    for (const file of [...files(DOCS, /\.mdx?$/), QUERY_README]) {
      for (const { code, line } of codeBlocks(readFileSync(file, 'utf8'))) {
        if (!code.includes('new QueryClient(')) continue
        blocks++
        for (const at of unsafeQueryClients(code)) offenders.push(`${relative(ROOT, file)}:${line + at - 1}`)
      }
    }
    expect(blocks, 'the scan must have something to judge').toBeGreaterThan(5)
    expect(offenders).toEqual([])
  })

  it('the `pyreon add @pyreon/query` recipe', () => {
    const sf = ts.createSourceFile('r.ts', readFileSync(RECIPES, 'utf8'), ts.ScriptTarget.Latest, true)
    const snippets: string[] = []
    const visit = (n: ts.Node): void => {
      if ((ts.isNoSubstitutionTemplateLiteral(n) || ts.isStringLiteral(n)) && n.text.includes('new QueryClient(')) {
        snippets.push(n.text)
      }
      ts.forEachChild(n, visit)
    }
    visit(sf)
    expect(snippets.length).toBeGreaterThan(0)
    for (const s of snippets) expect(unsafeQueryClients(s), s).toEqual([])
  })
})
