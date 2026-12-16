/**
 * #5176 review: copying a `Headers` into a plain object (or into another
 * `Headers` with `set`) one entry at a time keeps only the LAST `Set-Cookie`
 * value, because a `Headers` iterates each cookie as its own entry. That
 * dropped one of two cookies on every Node deployment (the generated server
 * wrote `res.writeHead(status, object)`), on ISR's BYPASS and unstored MISS
 * answers, and on a form action's re-render.
 *
 * The rule this locks: in the server-side source of `@pyreon/server`,
 * `@pyreon/runtime-server`, `@pyreon/zero` (adapter templates included) and
 * `@pyreon/vite-plugin`,
 * a header copy loop either names `set-cookie` (and handles it with
 * `getSetCookie()`) or does not fold at all. `Object.fromEntries(headers)` is
 * refused outright.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const PACKAGES = resolve(import.meta.dirname, '../../../..')
const ROOTS = ['core/server/src', 'core/runtime-server/src', 'zero/zero/src', 'tools/vite-plugin/src'].map((dir) => join(PACKAGES, dir))

function sources(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      if (name === 'tests' || name === 'node_modules') continue
      out.push(...sources(path))
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path)
  }

  return out
}

/** Header copy loops in `code` that fold entries without handling `set-cookie`. */
export function foldsSetCookie(code: string): string[] {
  const found: string[] = []
  const lines = code.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (/Object\.fromEntries\([^)]*headers/i.test(line)) found.push(`${i + 1}: ${line.trim()}`)
    // `x.headers.forEach((value, key) => …)` / `for (const [key, value] of headers)`.
    const each = /[hH]eaders\.forEach\(\(\s*(\w+)\s*,\s*(\w+)\s*\)/.exec(line)
    const of = /for\s*\(\s*const\s*\[\s*(\w+)\s*,\s*(\w+)\s*\]\s*of\s+[\w.]*[hH]eaders\b/.exec(line)
    const names = each ? { key: each[2]!, value: each[1]! } : of ? { key: of[1]!, value: of[2]! } : null
    if (names === null) continue
    // Code only: a comment that names set-cookie handles nothing.
    const body = lines
      .slice(i, i + 5)
      .map((l) => l.replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, ''))
      .join('\n')
    const { key, value } = names
    // Written under the entry's own name: an object slot or a `set`.
    const folds =
      new RegExp(`\\[\\s*${key}\\s*\\]\\s*=\\s*${value}\\b`).test(body) ||
      new RegExp(`\\.(set|setHeader)\\(\\s*${key}\\s*,\\s*${value}\\b`).test(body)
    if (folds && !/set-cookie/i.test(body)) found.push(`${i + 1}: ${line.trim()}`)
  }

  return found
}

describe('no header copy drops all but the last Set-Cookie', () => {
  it('the server-side source never folds Set-Cookie', () => {
    const offenders: string[] = []
    for (const root of ROOTS) {
      for (const file of sources(root)) {
        for (const hit of foldsSetCookie(readFileSync(file, 'utf8'))) offenders.push(`${relative(PACKAGES, file)}:${hit}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('the detector catches each shape that shipped', () => {
    expect(foldsSetCookie('const o = {}\nresponse.headers.forEach((v, k) => { o[k] = v })')).toHaveLength(1)
    expect(foldsSetCookie('state.headers.forEach((value, key) => ctx.headers.set(key, value))')).toHaveLength(1)
    expect(foldsSetCookie('rawRes.headers.forEach((v, k) => {\n  headers[k] = v\n})')).toHaveLength(1)
    expect(foldsSetCookie('for (const [k, v] of res.headers) out[k] = v')).toHaveLength(1)
    expect(foldsSetCookie('res.writeHead(200, Object.fromEntries(response.headers))')).toHaveLength(1)
    expect(foldsSetCookie('response.headers.forEach((v, k) => { if (k !== "set-cookie") o[k] = v })')).toEqual([])
    // A comment naming set-cookie does not count as handling it.
    expect(foldsSetCookie('// keeps set-cookie\nresponse.headers.forEach((v, k) => {\n  res.setHeader(k, v) // set-cookie too\n})')).toHaveLength(1)
  })
})
