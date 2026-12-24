// `if (auth.user === null) return; await save(); if (auth.user === null) return`: iOS and Android read an optional once
// and keep the copy. A second question goes to the source, and what follows it reads the value that was found there.
import { describe, expect, it } from 'vitest'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const component = (name: string, handler: string): string => `export function ${name}() {
  const auth = useAuth<User>()
  const map = useMap()
  const row = signal<User | null>(null)
  const busy = signal(false)
  const drop = () => { auth.signOut() }
  const clear = () => { row.set(null) }
  return <Button onPress={${handler}}>x</Button>
}`

const file = (...components: string[]): string => `import { signal } from '@pyreon/reactivity'
import { useAuth, useMap } from '@pyreon/hooks'
import { Button } from '@pyreon/primitives'
type User = { name: string; age: number }
const ann: User = { name: 'ann', age: 4 }
const save = async () => { console.log('saved') }
${components.join('\n')}`

/** Handlers, how often each reads the source (once for every question), and the copies that Kotlin takes, in order. */
const USER: Readonly<Record<string, readonly [handler: string, reads: number, copies: readonly string[]]>> = {
  'an if in the branch': ["() => { if (auth.user !== null) { console.log(auth.user.name); drop(); if (auth.user === null) console.log('gone') } }", 2, ['user']],
  'an if and nothing else': ["() => { if (auth.user !== null) { drop(); if (auth.user === null) console.log('gone') } }", 2, []],
  'an if by its value': ['() => { if (auth.user) { console.log(auth.user.name); drop(); if (auth.user) console.log(auth.user.name) } }', 2, ['user', 'user']],
  'an else if': ["() => { if (auth.user !== null) { console.log(auth.user.name); drop(); if (busy()) console.log('busy'); else if (auth.user !== null) console.log(auth.user.name) } }", 2, ['user', 'user']],
  'an if in a loop': ["() => { if (auth.user !== null) { console.log(auth.user.name); for (const i of [1, 2]) { drop(); if (auth.user === null) console.log('gone', i) } } }", 2, ['user']],
  'a second guard': ['() => { if (auth.user === null) return; console.log(auth.user.name); drop(); if (auth.user === null) return; console.log(auth.user.name) }', 2, ['user', 'user2']],
  'a second guard after an await': ['async () => { if (auth.user === null) return; console.log(auth.user.name); await save(); if (auth.user === null) return; console.log(auth.user.name) }', 2, ['user', 'user2']],
  'three guards': ['() => { if (!auth.user) return; console.log(auth.user.name); drop(); if (!auth.user) return; console.log(auth.user.name); drop(); if (!auth.user) return; console.log(auth.user.name) }', 3, ['user', 'user2', 'user3']],
  'a guard with a condition before it': ['() => { if (auth.user === null) return; console.log(auth.user.name); drop(); if (busy() || auth.user === null) return; console.log(auth.user.name) }', 2, ['user', 'user2']],
  'a guard with a condition after it': ['() => { if (auth.user === null || busy()) return; console.log(auth.user.name); drop(); if (auth.user === null || busy()) return; console.log(auth.user.name) }', 2, ['user', 'user2']],
  'a guard beside a name of the same word': ["() => { const user2 = 'x'; if (auth.user === null) return; console.log(auth.user.name); drop(); if (auth.user === null) return; console.log(auth.user.name, user2) }", 2, ['user', 'user3']],
  'an if with a condition before it': ['() => { if (auth.user !== null) { console.log(auth.user.name); drop(); if (busy() && auth.user !== null) console.log(auth.user.name) } }', 2, ['user', 'user']],
  'an if with a condition after it': ["() => { if (auth.user !== null) { console.log(auth.user.name); drop(); if (auth.user !== null && auth.user.age > 3) console.log(auth.user.name); else console.log('no') } }", 2, ['user', 'user']],
  // Nothing is read between the two questions: the first takes no copy, and the second is narrowed all the same.
  'a guard with a condition before it, at once': ['() => { if (auth.user === null) return; drop(); if (busy() || auth.user === null) return; console.log(auth.user.name) }', 2, ['user']],
  'a guard with a condition after it, at once': ['() => { if (auth.user === null || busy()) return; drop(); if (auth.user === null || busy()) return; console.log(auth.user.name) }', 2, ['user']],
  'an if with a condition before it, at once': ['() => { if (auth.user !== null) { drop(); if (busy() && auth.user !== null) console.log(auth.user.name) } }', 2, ['user']],
  'an if with a condition after it, at once': ['() => { if (auth.user !== null) { drop(); if (auth.user !== null && busy()) console.log(auth.user.name) } }', 2, ['user']],
  'an if in the else, at once': ["() => { if (auth.user === null) { console.log('gone') } else { drop(); if (busy() && auth.user !== null) console.log(auth.user.name) } }", 2, ['user']],
  'a loop': ['() => { if (auth.user !== null) { console.log(auth.user.name); while (auth.user !== null) { drop() } } }', 2, ['user']],
  'a choice': ["() => { if (auth.user !== null) { console.log(auth.user.name); drop(); console.log(auth.user === null ? 'gone' : auth.user.name) } }", 2, ['user', 'user']],
  'an and': ['() => { if (auth.user !== null) { console.log(auth.user.name); drop(); console.log(auth.user !== null && auth.user.age > 3) } }', 2, ['user', 'user']],
  'a fallback': ["() => { if (auth.user !== null) { console.log(auth.user.name); drop(); console.log(auth.user?.name ?? 'gone') } }", 2, ['user']],
  'a value': ['() => { if (auth.user !== null) { console.log(auth.user.name); drop(); console.log(!auth.user, Boolean(auth.user)) } }', 3, ['user']],
}

/** The same for a signal, whose copy must not take its name: a read of the signal would find the copy. */
const SIGNAL: Readonly<Record<string, readonly [handler: string, kotlin: string, swift: string]>> = {
  'an if in the branch': ["() => { if (row() !== null) { console.log(row()!.name); clear(); if (row() === null) console.log('gone') } }", 'if (row == null) {', 'if row == nil {'],
  'an if in a loop': ["() => { if (row() !== null) { console.log(row()!.name); for (const i of [1, 2]) { clear(); if (row() === null) console.log('gone', i) } } }", 'if (row == null) {', 'if row == nil {'],
  'an if by its value': ['() => { if (row() !== null) { console.log(row()!.name); clear(); if (row()) console.log(row()!.name) } }', 'when (val row = row) {', 'if let row {'],
  'a second guard': ['() => { if (row() === null) return; console.log(row()!.name); clear(); if (row() === null) return; console.log(row()!.name) }', 'val rowValue2 = row ?: run {', 'guard let rowValue2 = row else {'],
  'a fallback': ["() => { if (row() !== null) { console.log(row()!.name); clear(); console.log(row() ?? 'gone') } }", '(row ?: "gone")', '(row ?? "gone")'],
}

const WRITTEN = "() => { if (row() !== null) { row.set(null); if (row() === null) console.log('gone') } }"

const targets = (source: string) => ({ kotlin: transform(source, { target: 'kotlin' }), swift: transform(source, { target: 'swift' }) })

describe('an optional that is asked for again', () => {
  it.each(Object.entries(USER))('reads the service for each question: %s', (_, [handler, reads, copies]) => {
    const { kotlin, swift } = targets(file(component('App', handler)))
    expect([kotlin.warnings, swift.warnings]).toEqual([[], []])
    expect([kotlin.code.match(/auth\.user\.value/g)?.length, swift.code.match(/auth\.user\b/g)?.length]).toEqual([reads, reads])
    expect([...kotlin.code.matchAll(/val (\w+) = auth\.user\.value/g)].map((copy) => copy[1])).toEqual(copies)
    // The last copy is the one that is read from there on.
    const read = [...kotlin.code.matchAll(/\b(user\d?)\.(?:name|age)/g)].map((use) => use[1])
    expect([...new Set(read)]).toEqual([...new Set(copies)])
  })

  it('a choice and an and read the copy of their own question', () => {
    const choice = targets(file(component('App', USER['a choice']![0])))
    expect(choice.kotlin.code).toContain('when (val user = auth.user.value) { null -> "gone" else -> user.name }')
    expect(choice.swift.code).toContain('(auth.user.map { user in user.name } ?? "gone")')
    const and = targets(file(component('App', USER['an and']![0])))
    expect(and.kotlin.code).toContain('when (val user = auth.user.value) { null -> false else -> user.age > 3L }')
    expect(and.swift.code).toContain('(auth.user.map { user in user.age > 3 } ?? false)')
  })

  it('takes no copy on iOS that nobody reads', () => {
    const { swift } = targets(file(component('App', USER['an if and nothing else']![0]), component('Guard', "() => { if (auth.user === null) return; drop(); if (auth.user === null) console.log('gone') }")))
    expect(swift.warnings).toEqual([])
    expect(swift.code).not.toMatch(/let user\b/)
  })

  it.each(Object.entries(SIGNAL))('reads the signal for each question: %s', (_, [handler, kotlinHas, swiftHas]) => {
    const { kotlin, swift } = targets(file(component('App', handler)))
    expect([kotlin.warnings, swift.warnings]).toEqual([[], []])
    expect(kotlin.code).toContain(kotlinHas)
    expect(swift.code).toContain(swiftHas)
    expect(kotlin.code).toContain('val rowValue = row')
    expect(swift.code).toContain('let rowValue = row')
  })

  it('a signal that is written and only asked for again needs no copy', () => {
    const { kotlin, swift } = targets(file(component('App', WRITTEN)))
    expect([kotlin.warnings, swift.warnings]).toEqual([[], []])
    expect(kotlin.code).toContain('if (row == null) {')
    expect(swift.code).toContain('if row == nil {')
    expect(`${kotlin.code}${swift.code}`).not.toMatch(/(?:val|let) row/)
  })

  it('reads an error and the marker of a map again', () => {
    const { kotlin, swift } = targets(file(component('App', "() => { if (auth.error !== undefined) { console.log(auth.error); drop(); if (auth.error === undefined) console.log('gone') } if (map.selectedMarkerId !== null) { console.log(map.selectedMarkerId); drop(); if (map.selectedMarkerId === null) console.log('gone') } }")))
    expect([kotlin.warnings, swift.warnings]).toEqual([[], []])
    expect(kotlin.code).toContain('if (auth.error.value == null) {')
    expect(kotlin.code).toContain('if (map.selectedMarkerId.value == null) {')
    expect(swift.code).toContain('if auth.error == nil {')
    expect(swift.code).toContain('if map.selectedMarkerId == nil {')
  })

  it('a second question behind another condition is narrowed for every kind of value', () => {
    const twice = (read: string, use: string): string => `() => { if (${read} === null) return; if (busy() || ${read} === null) return; ${use} }`
    const inside = (read: string, use: string): string => `() => { if (${read} !== null) { if (busy() && ${read} !== null) { ${use} } } }`
    for (const form of [twice, inside]) {
      const marker = targets(file('function show(x: string) { console.log(x) }', component('App', form('map.selectedMarkerId', 'show(map.selectedMarkerId)'))))
      expect([marker.kotlin.warnings, marker.swift.warnings]).toEqual([[], []])
      for (const { code } of [marker.kotlin, marker.swift]) expect(code).toContain('show(selectedMarkerId)')
      const signalRead = targets(file(component('App', form('row()', 'console.log(row()!.name)'))))
      expect([signalRead.kotlin.warnings, signalRead.swift.warnings]).toEqual([[], []])
      expect(signalRead.kotlin.code).toMatch(/val row = row(?: \?: run \{|\)\) \{|\) \{)/)
      expect(signalRead.swift.code).toMatch(/(?:guard|if) let row(?: else)? \{/)
    }
  })

  it('a constant in a loop takes the value of its round', () => {
    for (const [loop, reads] of [['while (auth.user !== null) { const now = auth.user; if (now === null) break; console.log(now.name); drop() }', 3], ['do { const now = auth.user; if (now !== null) console.log(now.name); drop() } while (auth.user !== null)', 3]] as const) {
      const { kotlin, swift } = targets(file(component('App', `() => { if (auth.user !== null) { ${loop} } }`)))
      expect([kotlin.warnings, swift.warnings]).toEqual([[], []])
      expect([kotlin.code.match(/auth\.user\.value/g)?.length, swift.code.match(/auth\.user\b/g)?.length]).toEqual([reads, reads])
      expect(kotlin.code).toContain('val now = auth.user.value')
      expect(swift.code).toContain('let now = auth.user')
    }
  })

  it('a loop that reads what it asks for is named: one copy cannot serve every round', () => {
    const { kotlin, swift } = targets(file(component('App', '() => { if (auth.user !== null) { while (auth.user !== null) { console.log(auth.user.name); drop() } } }')))
    expect(kotlin.warnings).toEqual([expect.stringContaining('`auth.user.value`: the branch that follows reads it as NON-optional')])
    expect(swift.warnings).toEqual([expect.stringContaining('`auth.user`: the branch that follows reads it as NON-optional')])
  })

  it('a constant is not read again: only an assignment changes it', () => {
    const { kotlin, swift } = targets(file(component('App', '() => { const user = auth.user; if (user === null) return; drop(); if (user === null) return; console.log((user ?? ann).name) }')))
    expect([kotlin.warnings, swift.warnings]).toEqual([[], []])
    expect([kotlin.code.match(/auth\.user\.value/g)?.length, swift.code.match(/auth\.user\b/g)?.length]).toEqual([1, 1])
    expect(swift.code).toContain('print((user).name)')
  })

  it('all of them build', () => {
    const loops = ['() => { if (auth.user !== null) { while (auth.user !== null) { const now = auth.user; if (now === null) break; console.log(now.name); drop() } } }', '() => { if (auth.user !== null) { do { const now = auth.user; if (now !== null) console.log(now.name); drop() } while (auth.user !== null) } }']
    const signals = ['() => { if (row() === null) return; if (busy() || row() === null) return; console.log(row()!.name) }', '() => { if (map.selectedMarkerId !== null) { if (busy() && map.selectedMarkerId !== null) console.log(map.selectedMarkerId.length) } }']
    const handlers = [...[...Object.values(USER), ...Object.values(SIGNAL), [WRITTEN]].map(([handler]) => handler), ...loops, ...signals]
    const { kotlin, swift } = targets(file(...handlers.map((handler, i) => component(`Asks${i}`, handler))))
    expect([validateSwiftWithStubs(swift.code).error ?? '', validateKotlin(kotlin.code).error ?? '']).toEqual(['', ''])
  }, 240_000)
})
