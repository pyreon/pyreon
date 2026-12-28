import { describe, expect, it } from 'vitest'
import { findProblems, hooksOf } from '../../../../../scripts/check-lasting-hooks'

/** `scripts/check-lasting-hooks.ts`: a hook that makes something makes it for the whole life of a component. */

const FILE = 'packages/fundamentals/it/src/use-it.ts'

const problemsOf = (source: string, reads: string[] = [], startsOver: Record<string, string> = {}): string[] =>
  findProblems(hooksOf(FILE, source), { it: reads }, startsOver)

describe('hooks that make no part that lasts', () => {
  it.each([
    ['a signal', 'export function useIt() {\n  const on = signal(false)\n  return on\n}'],
    ['something made elsewhere', 'export function useIt() {\n  return makeIt()\n}'],
    ['a constant', 'export const useIt = () => signal(0)'],
    ['the word only in a comment', 'export function useIt() {\n  // _lasting(useIt, null, makeIt)\n  return makeIt()\n}'],
    ['the call only in the function after it', 'export function useIt() {\n  return makeIt()\n}\nfunction makeIt() {\n  return _lasting(makeIt, null, make)\n}'],
  ])('%s', (_name, source) => {
    expect(problemsOf(source)).toEqual([`${FILE}: "it useIt" makes no part that lasts, and is not listed with a reason.`])
  })

  it.each([
    ['_lasting', 'export function useIt() {\n  return _lasting(useIt, null, makeIt)\n}'],
    ['_lastingWith', 'export function useIt<T>(options: T) {\n  return _lastingWith<T, It>([useIt, options.id], options, makeIt)\n}'],
    ['_lastingOn, after two overloads', 'export function useIt(a: string): It\nexport function useIt(a: number): It\nexport function useIt(a: unknown) {\n  return _lastingOn(useIt, a, makeIt)\n}'],
  ])('is none of them: %s', (_name, source) => {
    expect(problemsOf(source)).toEqual([])
  })

  it('may be listed, with what they do', () => {
    expect(problemsOf('export function useIt() {\n  return useContext(It)\n}', ['useIt'])).toEqual([])
    expect(problemsOf('export function useIt() {\n  onMount(listen)\n}', [], { 'it useIt': 'a listener without a memory' })).toEqual([])
  })

  it('are no longer hooks that only read, once they make something', () => {
    expect(problemsOf('export function useIt() {\n  return signal<number>(0)\n}', ['useIt'])).toEqual([
      `${FILE}: "it useIt" is listed as a hook that only reads, and calls signal<number>().`,
    ])
  })

  it('leave the list when they are gone or make a part that lasts', () => {
    const lasting = 'export function useIt() {\n  return _lasting(useIt, null, makeIt)\n}'
    expect(problemsOf(lasting, ['useOther'], { 'it useIt': 'a reason' })).toEqual([
      'The list has "it useOther", which no package exports. Remove the entry.',
      'The list has "it useIt", which makes a part that lasts. Remove the entry.',
    ])
  })

  it('are looked for where an app takes its hooks from', () => {
    const source = 'export function useIt() {\n  return signal(0)\n}'
    const found = ['packages/zero/it/src/a/use-it.ts', 'packages/tools/it/src/use-it.ts', 'packages/core/runtime-dom/src/compat-hooks.ts', 'packages/fundamentals/it/src/manifest.ts']
    expect(found.map((file) => hooksOf(file, source).map((hook) => hook.name))).toEqual([['it useIt'], [], [], []])
  })
})
