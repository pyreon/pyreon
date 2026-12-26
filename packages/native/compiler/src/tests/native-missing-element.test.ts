// An element that a list does not have is `undefined` on the web, and a crash in Swift and Kotlin. Where the code asks
// for that, the read gives nothing on every target; where neither target can follow the question, the build says so.

import { describe, expect, it } from 'vitest'
import { transform } from './first-party-plugins'

const TARGETS = ['swift', 'kotlin'] as const
type Target = (typeof TARGETS)[number]

const emit = (body: string, target: Target) =>
  transform(`export function pick(xs: string[], rows: number[][], fs: ((n: number) => number)[], i: number): number | string {\n${body}\n}`, { target })

/** How the read of `xs[i]` is written: one that gives nothing outside the list, and one that ends the app there. */
const ASKS = { swift: 'let v = (xs.indices.contains(i) ? xs[i] : nil)', kotlin: 'val v = xs.getOrNull((i).toInt())' } as const
const PLAIN = { swift: /(?:let|var) v = xs\[i\]/, kotlin: /va[lr] v = xs\[\(i\)\.toInt\(\)\]/ } as const

describe.each(TARGETS)('a read that the code asks about gives nothing outside the list (%s)', (target) => {
  it.each([
    ['before it leaves', 'const v = xs[i]\nif (v === undefined) return 0\nreturn v.length'],
    ['with the value on the right', 'const v = xs[i]\nif (undefined === v) return 0\nreturn v.length'],
    ['before it throws', "const v = xs[i]\nif (v === undefined) throw new Error('none')\nreturn v.length"],
    ['before it leaves in one of two ways', 'const v = xs[i]\nif (v === undefined) { if (i > 1) { return 1 } else { return 2 } }\nreturn v.length'],
    ['in an `if` that leaves only sometimes, and again', 'const v = xs[i]\nif (v === undefined) { if (i > 1) { return 1 } }\nreturn v === undefined ? 0 : v.length'],
    ['in an `if` that does nothing, and again', 'const v = xs[i]\nif (v === undefined) {}\nreturn v === undefined ? 0 : v.length'],
    ['around the use', 'const v = xs[i]\nif (v !== undefined) { return v.length }\nreturn 0'],
    ['with the use in `else`', 'const v = xs[i]\nif (v === undefined) { console.log(1) } else { return v.length }\nreturn 0'],
    ['with `?.`', 'const v = xs[i]\nreturn v?.length ?? 0'],
    ['before a loop', 'const v = xs[i]\nif (v === undefined) return 0\nfor (let k = 0; k < v.length; k++) { console.log(k) }\nwhile (v.length > 3) { console.log(v.length); break }\nreturn v.length'],
    ['before a `try`', 'const v = xs[i]\nif (v === undefined) return 0\ntry { console.log(v.length) } catch (e) { console.log(v.length) } finally { console.log(v.length) }\nreturn v.length'],
    ['before a `try` without a `catch`', 'const v = xs[i]\nif (v === undefined) return 0\ntry { console.log(v.length) } finally { console.log(1) }\nreturn v.length'],
    ['before a `switch`', "const v = xs[i]\nif (v === undefined) return 0\nswitch (v) { case 'a': return v.length\ndefault: return 1 }"],
    ['beside a function with a parameter of that name', "const v = xs[i]\nconst size = (v: string) => v.length\nreturn v === undefined ? 0 : size('a')"],
  ])('%s', (_name, body) => {
    const { code, warnings } = emit(body, target)
    expect(code).toContain(ASKS[target])
    expect(warnings).toEqual([])
  })

  it('and a value that fills it stands in the read', () => {
    const { code, warnings } = emit("let v = xs[i]\nif (v === undefined) v = 'none'\nreturn v", target)
    expect(code).toContain(target === 'swift' ? 'let v = ((xs.indices.contains(i) ? xs[i] : nil) ?? "none")' : 'val v = (xs.getOrNull((i).toInt()) ?: "none")')
    expect(warnings).toEqual([])
  })

  it('a list and a function that may be missing are asked the same way', () => {
    const called = emit('const v = fs[i]\nreturn v?.(1) ?? 0', target)
    expect(called.code).toContain(target === 'swift' ? '(v?(1) ?? 0)' : '(v?.invoke(1L) ?: 0L)')
    expect(called.warnings).toEqual([])
    expect(emit('const v = rows[i]\nreturn v?.[0] ?? 0', 'kotlin').code).toContain('(v?.getOrNull(0) ?: 0L)')
  })
})

describe.each(TARGETS)('a read whose question neither target can follow stays as it is, and is named (%s)', (target) => {
  it.each([
    ['used in a function that runs later', 'const v = xs[i]\nconst size = () => v.length\nreturn v === undefined ? 0 : size()'],
    ['used in a function with statements', 'const v = xs[i]\nconst size = () => { console.log(1); return v.length }\nreturn v === undefined ? 0 : size()'],
    ['used behind `&&`', 'const v = xs[i]\nreturn v !== undefined && v.length > 0 ? 1 : 0'],
    ['filled where it is there', "let v = xs[i]\nif (v !== undefined) v = 'some'\nreturn v"],
    ['filled with a value made of it', "let v = xs[i]\nif (v === undefined) v = v + 'x'\nreturn v"],
  ])('%s', (_name, body) => {
    const { code, warnings } = emit(body, target)
    expect(code).toMatch(PLAIN[target])
    expect(warnings).toContainEqual(expect.stringMatching(/`v` holds an indexed read and is tested for undefined, but is also used where neither target can narrow it/))
  })
})
