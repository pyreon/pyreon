/**
 * No template may create a `QueryClient` at module scope (#4998).
 *
 * A module is evaluated once per server process, so a module-level client is
 * ONE cache for every request a scaffolded app renders: `useQuery` fetches
 * during a server render, and what it fetched for one visitor is rendered for
 * the next (reproduced through the real server path in
 * `@pyreon/query`'s `ssr-request-scope.ssr.test.ts`). The scaffold creates the
 * client inside the root layout instead — once per request on the server, once
 * per app in the browser.
 *
 * "Module scope" is read structurally: a `new QueryClient` at brace depth 0,
 * with comments, strings and template literals skipped so neither a comment
 * nor a string mentioning it counts.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const TEMPLATES = join(import.meta.dirname, '..', '..', 'templates')

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules') continue
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path))
    else if (/\.(?:[cm]?[jt]sx?)$/.test(name)) out.push(path)
  }

  return out
}

/** Offsets of every `new QueryClient` that sits at brace depth 0. */
function moduleScopeQueryClients(code: string): number[] {
  const found: number[] = []
  let depth = 0
  let i = 0
  while (i < code.length) {
    const c = code[i]!
    const next = code[i + 1]
    if (c === '/' && next === '/') {
      i = code.indexOf('\n', i)
      if (i === -1) break
      continue
    }
    if (c === '/' && next === '*') {
      const end = code.indexOf('*/', i + 2)
      i = end === -1 ? code.length : end + 2
      continue
    }
    if (c === '"' || c === "'" || c === '`') {
      i++
      while (i < code.length && code[i] !== c) i += code[i] === '\\' ? 2 : 1
      i++
      continue
    }
    if (c === '{') depth++
    else if (c === '}') depth--
    else if (depth === 0 && code.startsWith('new QueryClient', i) && !/\w/.test(code[i + 15] ?? '')) {
      found.push(i)
    }
    i++
  }

  return found
}

describe('create-zero templates — no module-scope QueryClient', () => {
  it('the detector sees module scope and only module scope', () => {
    expect(moduleScopeQueryClients('const c = new QueryClient()\n')).toHaveLength(1)
    expect(moduleScopeQueryClients('export const c = new QueryClient({ a: 1 })')).toHaveLength(1)
    expect(moduleScopeQueryClients('function L() {\n  const c = new QueryClient()\n}')).toEqual([])
    expect(moduleScopeQueryClients('// const c = new QueryClient()\n/* new QueryClient() */')).toEqual([])
    expect(moduleScopeQueryClients("const s = 'new QueryClient()'; const t = `{${'x'}}`")).toEqual([])
    expect(moduleScopeQueryClients('const c = new QueryClientProvider()')).toEqual([])
  })

  it('every template creates its QueryClient inside a component', () => {
    const files = sourceFiles(TEMPLATES)
    expect(files.length, 'no template sources found — the path is wrong').toBeGreaterThan(10)
    const offenders: string[] = []
    let clients = 0
    for (const file of files) {
      const code = readFileSync(file, 'utf8')
      clients += code.split('new QueryClient(').length - 1
      for (const at of moduleScopeQueryClients(code)) {
        const line = code.slice(0, at).split('\n').length
        offenders.push(`${relative(TEMPLATES, file)}:${line}`)
      }
    }
    // The scan must have something to judge: the app template and the store
    // feature's layout overlay both create one.
    expect(clients).toBeGreaterThanOrEqual(2)
    expect(
      offenders,
      'a QueryClient at module scope is one cache shared by every server request — create it inside the layout',
    ).toEqual([])
  })
})
