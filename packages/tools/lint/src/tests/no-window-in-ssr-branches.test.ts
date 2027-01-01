/**
 * `pyreon/no-window-in-ssr` in the branches of a test for the server: what a
 * server skips is as safe in `isServer ? '' : window…` as after an early return.
 */
import { describe, expect, it } from 'vitest'
import { allRules } from '../rules/index'
import { lintFile } from '../runner'

const ID = 'pyreon/no-window-in-ssr'
const HEAD = `import { isClient, isServer } from '@pyreon/reactivity'\n`

const reported = (code: string): string[] =>
  lintFile('/p/src/a.ts', HEAD + code, allRules, { rules: { [ID]: 'error' } })
    .diagnostics.filter((d) => d.ruleId === ID)
    .map((d) => (HEAD + code).slice(d.span.start, d.span.end + 9))

describe('a browser global where no server comes', () => {
  it.each([
    `export const origin = isServer ? '' : window.location.origin`,
    `export const origin = !isClient ? '' : window.location.origin`,
    `export const origin = typeof window === 'undefined' ? '' : window.location.origin`,
    `export const origin = (closed) => isServer || closed ? '' : window.location.origin`,
    `export let origin = ''\nif (isServer) origin = 'x'\nelse origin = window.location.origin`,
    `export let origin = ''\nif (isServer) { origin = 'x' } else if (origin) { origin = window.location.origin }`,
    `export const isWide = () => isServer || window.innerWidth > 800`,
    `export const origin = () => { if (isServer) return ''\n  return window.location.origin }`,
  ])('%s', (code) => {
    expect(reported(code)).toEqual([])
  })
})

describe('a browser global that a server reads', () => {
  it.each([
    `export const origin = isServer ? window.location.origin : ''`,
    `export const origin = (closed) => isServer && closed ? '' : window.location.origin`,
    `export let origin = ''\nif (isServer) origin = window.location.origin\nelse origin = ''`,
    `export const isWide = () => isServer && window.location`,
    `export const isWide = () => isServer ?? window.location`,
    `export const origin = (isServer ? '' : 'x') + window.location.origin`,
    `export const origin = (closed) => closed ? '' : window.location.origin`,
  ])('%s', (code) => {
    expect(reported(code)).toEqual(['window.location'])
  })
})
