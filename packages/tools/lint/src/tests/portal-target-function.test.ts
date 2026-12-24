import { describe, expect, it } from 'vitest'
import { allRules } from '../rules/index'
import { lintFile } from '../runner'

/**
 * A `<Portal>`'s `target` function runs when the browser mounts the Portal and
 * never on the server, so it is the place to read `document`. The value form is
 * read while the component runs, on the server too.
 */
const run = (rule: string, src: string) =>
  lintFile('/p/src/page.tsx', src, allRules, { rules: { [rule]: 'error' } }).diagnostics.length

describe.each(['pyreon/no-window-in-ssr', 'pyreon/no-dom-in-setup'])('%s and a Portal target', (rule) => {
  it('accepts a function, inline or named', () => {
    expect(run(rule, `export const C = () => <Portal target={() => document.getElementById('m')}>x</Portal>`)).toBe(0)
    const named = `export function C() {
  const place = () => document.getElementById('m')
  return <Portal target={place}>x</Portal>
}`
    expect(run(rule, named)).toBe(0)
  })

  it('knows a Portal by the name it is imported under, also beside a component of its own', () => {
    const renamed = `import { Portal as CorePortal } from '@pyreon/core'
export function Portal() { return <CorePortal target={() => document.getElementById('m')}>x</CorePortal> }`
    expect(run(rule, renamed)).toBe(0)
    const namespace = `import * as Core from '@pyreon/core'
export const C = () => <Core.Portal target={() => document.getElementById('m')}>x</Core.Portal>`
    expect(run(rule, namespace)).toBe(0)
    expect(run(rule, namespace.replaceAll('Core.Portal', 'Core.Box'))).toBe(1)
    expect(run(rule, namespace.replace('import * as Core', 'import Core'))).toBe(1)
    const other = `import { Box as CorePortal } from './box'
export const C = () => <CorePortal target={() => document.getElementById('m')}>x</CorePortal>`
    expect(run(rule, other)).toBe(1)
  })

  it('reports the value, and a function in any other prop', () => {
    expect(run(rule, `export const C = () => <Portal target={document.getElementById('m')}>x</Portal>`)).toBe(1)
    expect(run(rule, `export const C = () => <Box target={() => document.getElementById('m')}>x</Box>`)).toBe(1)
    const own = `function Portal(p) { return p.target() }
export const C = () => <Portal target={() => document.getElementById('m')}>x</Portal>`
    expect(run(rule, own)).toBe(1)
  })
})

it('no-dom-in-setup accepts an event handler, which only the browser calls', () => {
  const src = `export const C = () => <button onClick={() => document.getElementById('m')}>x</button>`
  expect(run('pyreon/no-dom-in-setup', src)).toBe(0)
  expect(run('pyreon/no-dom-in-setup', `export const C = () => { document.getElementById('m'); return null }`)).toBe(1)
})
