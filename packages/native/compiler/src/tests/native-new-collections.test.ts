// Which functions of a file give a NEW `Map` or `Set` on every path. Only the call of such a function is the one copy of
// what it gives: a Swift collection is copied when it is handed on, so a shared one would no longer be shared.

import { parseSync } from 'oxc-parser'
import { describe, expect, it } from 'vitest'
import { collectFreshCollectionFunctions } from '../reference-handles'

type Program = Parameters<typeof collectFreshCollectionFunctions>[0]

const givesNew = (source: string): readonly string[] => {
  const { program, errors } = parseSync('/app/input.tsx', source, { lang: 'tsx', sourceType: 'module' })
  expect(errors).toEqual([])

  return [...collectFreshCollectionFunctions(program as unknown as Program)]
}

describe('a function gives a new collection', () => {
  it.each([
    ['that it returns at once', 'const make = () => new Map()'],
    ['in a function expression', 'const make = function () { return new Set([1]) }'],
    ['that it fills first', "function make() { const m = new Map(); m.set('a', 1); return m }"],
    ['that it asks for its size', 'function make() { const m = new Set([1]); console.log(m.size); return m }'],
    ['one of two', 'function make(b: boolean) { return b ? new Map() : new Map([[1, 2]]) }'],
    ['one of two that it holds', 'function make(b: boolean) { const m = new Map(); const n = new Map(); return b ? m : n }'],
    ['one of three', 'function make(b: number) { const m = new Map(); return b > 1 ? m : b > 0 ? new Map() : m }'],
    ['beside a function with a parameter of its name', 'function make() { const m = new Set(); [1].forEach((m) => console.log(m)); return m }'],
    ['beside a function that does not read it', "function make() { const m = new Set(); [1].forEach((x) => console.log(x, ['m'])); return m }"],
    ['beside a member of its name', 'function make(o: { m: number }) { const m = new Set(); console.log(o.m); return m }'],
  ])('%s', (_name, source) => expect(givesNew(source)).toEqual(['make']))
})

describe('a function gives something that can be shared', () => {
  it.each([
    ['a parameter', 'function make(m: Map<string, number>) { return m }'],
    ['a collection of the file', 'const all = new Map()\nfunction make() { return all }'],
    ['one that it gives away first', 'function make() { const m = new Map(); keep(m); return m }\nfunction keep(m: unknown) {}'],
    ['one that a list holds', 'function make() { const m = new Map(); const all = [m]; return m }'],
    ['one that a function keeps', 'function make() { const m = new Map(); const later = () => m.clear(); return m }'],
    ['one that a function keeps in a list', 'function make() { const m = new Map(); const later = () => [1, [m]]; return m }'],
    ['one that a function in a function keeps', 'function make() { const m = new Map(); const later = function () { return () => m }; return m }'],
    ['one that a condition asks for', 'function make() { const m = new Map(); return m ? m : new Map() }'],
    ['another value beside it', 'function make(b: boolean) { const m = new Map(); const x = b ? m : undefined; return m }'],
    ['nothing on one of its paths', 'function make(b: boolean) { if (b) return; return new Map() }'],
    ['nothing at all', 'function make() { new Map() }'],
    ['another function', 'const make = () => () => new Map()'],
    ['a function that is only declared', 'declare function make(): Map<string, number>'],
    ['a name that is bound twice', 'const make = () => new Map()\nfunction other() { const make = 1; return make }'],
  ])('%s', (_name, source) => expect(givesNew(source)).not.toContain('make'))
})
