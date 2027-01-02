import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { jvmPath } from './differential-harness'
import { transform } from './first-party-plugins'
import { componentNames, pressInKotlin, pressInSwift, pressOnWeb } from './press-harness'

/**
 * A `switch` runs as on the web: a case without a `break` runs on into the next one, `default` is what no case matches
 * wherever it stands, and `break` leaves the `switch` and `continue` the loop around it.
 */

const HEAD = `
import { signal } from '@pyreon/reactivity'
import { Button } from '@pyreon/primitives'
type Kind = 'a' | 'b' | 'c'
function say(line: string): void { console.log(line) }`

const FILE = `
function runsOn(n: number): string {
  let s = ''
  switch (n) { case 1: s = s + 'one '; case 2: s = s + 'two '; case 3: { s = s + 'three '; break } case 4: s = s + 'four '; break; default: s = s + 'other ' }
  return s
}
function runsOnIntoDefault(n: number): string {
  let s = ''
  switch (n) { case 1: s = s + 'one '; default: s = s + 'other '; case 2: s = s + 'two ' }
  return s
}
function runsOnWithItsOwn(n: number): string {
  let s = ''
  switch (n) { case 1: { const word = 'a'; s = s + word } case 2: { const word = 'b'; if (n > 5) break; s = s + word } case 3: { const word = 'c'; s = s + word } }
  return s
}
function runsOnFromBraces(n: number): string {
  const word = 'x'
  let s = ''
  switch (n) { case 1: { const word = 'inner'; s = s + word } case 2: s = s + word; case 3: { const word = 'last'; s = s + word } s = s + word }
  return s
}
function runsOnWithAnother(n: number): string {
  let s = ''
  switch (n) { case 1: const first = 'x'; s = s + first; case 2: const second = 'y'; s = s + second }
  return s
}
function runsOnSometimes(n: number, stop: boolean): string {
  switch (n) { case 1: if (stop) return 'stopped'; case 2: return 'two' }
  return 'after'
}
function defaultFirst(n: number): string { switch (n) { default: return 'other'; case 1: return 'one'; case 2: return 'two' } }
function emptyLast(n: number): string { let s = 'x'; switch (n) { default: s = 'other'; break; case 1: case 2: } return s }
function leavesEarly(n: number, stop: boolean): string {
  switch (n) { case 1: if (stop) break; return 'one'; default: return 'other' }
  return 'after'
}
function leavesTry(n: number): string {
  let s = ''
  switch (n) { case 1: try { if (s === '') break; s = 'no' } finally { s = s + 'finally ' } s = 'no'; break; default: s = 'other' }
  return s
}
function noCase(n: number): string { switch (n) { case 1: if (n > 0) { break } return 'never' } return 'after' }
function inALoop(xs: number[]): string {
  let s = ''
  for (const x of xs) {
    switch (x) { case 1: if (s !== '') break; s = s + 'first '; break; case 2: if (s === '') continue; s = s + 'two '; break; case 3: if (s !== '') break; default: s = s + 'other ' }
    s = s + '| '
  }
  return s
}
function inACount(n: number): string {
  let s = ''
  for (let i = 0; i < n; i++) {
    switch (i) { case 0: continue; case 1: if (n > 3) break; s = s + 'one '; break; case 2: while (true) { if (s.length > 20) break; s = s + 'w' } s = s + ' '; break; default: s = s + 'other ' }
    s = s + '| '
  }
  return s
}
function inEach(n: number): string {
  let i = 0
  let s = ''
  do { i = i + 1; switch (i) { case 1: if (n > 5) continue; if (n > 2) break; s = s + 'one '; break; case 2: s = s + 'two ' } s = s + '| ' } while (i < n)
  return s
}
function nested(a: number, b: number): string {
  switch (a) {
    case 1:
      switch (b) { case 1: if (a > 0) break; return 'never'; case 2: return 'inner' }
      if (b === 3) break
      return 'after inner'
    default:
      return 'other'
  }
  return 'after outer'
}
function toALabel(xs: number[]): string {
  let s = ''
  outer: for (const x of xs) {
    for (let i = 0; i < 3; i++) {
      switch (x) { case 1: if (i > 0) continue outer; break; case 2: if (i > 1) break outer }
      s = s + x + ':' + i + ' '
    }
  }
  return s
}
function countsToALabel(n: number): string {
  let s = ''
  outer: for (let i = 0; i < n; i++) {
    let j = 0
    inner: do { j = j + 1; if (j > i) continue outer; if (i > 2) break outer; if (j === 2) break inner; s = s + i + ':' + j + ' ' } while (true)
    s = s + '| '
  }
  return s
}`

const SRC = `${HEAD}${FILE}
export function Cases() {
  const go = () => {
    for (const n of [1, 2, 3, 4, 5]) say(runsOn(n) + '/ ' + runsOnIntoDefault(n) + runsOnWithItsOwn(n) + runsOnFromBraces(n) + ' ' + runsOnWithAnother(n))
    say(runsOnSometimes(1, true) + ' ' + runsOnSometimes(1, false) + ' ' + runsOnSometimes(2, true) + ' ' + runsOnSometimes(3, true))
    for (const n of [1, 2, 3]) say(defaultFirst(n) + ' ' + emptyLast(n))
    say(leavesEarly(1, true) + ' ' + leavesEarly(1, false) + ' ' + leavesEarly(2, true))
    say(leavesTry(1) + leavesTry(2)); say(noCase(1) + ' ' + noCase(2))
    say('end')
  }
  return <Button onPress={go}>x</Button>
}
export function Loops() {
  const go = () => {
    say(inALoop([2, 1, 1, 2, 3, 4])); say(inALoop([3, 3]))
    say(inACount(3)); say(inACount(5))
    say(inEach(2)); say(inEach(4)); say(inEach(6))
    say(nested(1, 1) + ', ' + nested(1, 2) + ', ' + nested(1, 3) + ', ' + nested(2, 1))
    say(toALabel([1, 3, 2, 4])); say(countsToALabel(6))
    say('end')
  }
  return <Button onPress={go}>x</Button>
}
export function InAHandler() {
  const n = signal(1)
  const kind = signal<Kind>('c')
  const word = signal('')
  const go = () => {
    switch (n()) { case 1: word.set('one'); if (word() === 'one') break; say('never'); case 2: say('never') }
    say(word())
    switch (n()) { case 1: { const word = 'hides'; say(word) } case 2: say(word()) }
    switch (kind()) { case 'a': say('never'); break; case 'b': say('never') }
    switch (word()) { case 'one': say('matched'); case 'two': say('ran on'); break; default: say('never') }
    say('end')
  }
  return <Button onPress={go}>x</Button>
}
`

describe('a switch runs as on the web', () => {
  const web = pressOnWeb(SRC)

  it('every component runs to its end on the web', () => {
    expect(Object.keys(web)).toEqual(componentNames(SRC))
    expect(Object.entries(web).filter(([, lines]) => !lines.endsWith('end'))).toEqual([])
  })

  it.each(['swift', 'kotlin'] as const)('%s: nothing is named', (target) => {
    expect(transform(SRC, { target }).warnings).toEqual([])
  })

  it('a case that ends the switch at its end stands alone', () => {
    const src = `function f(n: number): string { let s = ''; switch (n) { case 1: s = 'a'; break; default: s = 'b' } return s }\nexport function App() { return <Text>{f(1)}</Text> }`
    expect(transform(src, { target: 'kotlin' }).code).toMatch(/when \(n\) \{\n\s+1L -> \{\n\s+s = "a"\n\s+\}\n\s+else -> \{\n\s+s = "b"\n\s+\}\n\s+\}\n\s+return s/)
    expect(transform(src, { target: 'swift' }).code).toMatch(/case 1:\n\s+s = "a"\n\s+default:\n\s+s = "b"\n\s+\}/)
  })

  it.skipIf(!isSwiftcAvailable())('in Swift', () => {
    expect(pressInSwift(SRC)).toEqual(web)
  })

  it.skipIf(!isKotlincAvailable() || jvmPath() === undefined)('in Kotlin', () => {
    expect(pressInKotlin(SRC)).toEqual(web)
  })
})
