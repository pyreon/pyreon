// `insert` and `delete` of `useDatabase()` say whether the change is saved, on the web, on iOS and on Android. An app asks
// for the answer in a condition, keeps it, passes it on from a function of its own, or ignores it. Each of these has to
// compile on both targets, against stubs that mirror the runtimes.
import { describe, expect, it } from 'vitest'
import { isKotlincAvailable, isSwiftcAvailable } from '../validate'
import { transform, validateKotlin, validateSwiftWithStubs } from './first-party-plugins'

const SRC = `import { useDatabase, useSecureStorage } from '@pyreon/hooks'
import { Button, Stack, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'

export function App() {
  const db = useDatabase()
  const secrets = useSecureStorage()
  const message = signal('')
  const online = signal(true)
  const save = (text: string) => db.insert('notes', { id: '1', fields: { text } })
  const remove = () => db.delete('notes', '1')
  const keep = () => secrets.write('token', 'abc')
  const early = () => {
    if (online()) return db.insert('notes', { id: '2', fields: {} })
    return false
  }
  const ignore = () => {
    db.insert('notes', { id: '3', fields: {} })
    db.delete('notes', '3')
  }
  const ask = () => {
    if (!db.insert('notes', { id: '4', fields: {} })) message.set('Not saved')
    const removed = db.delete('notes', '4')
    if (!removed) message.set('Not removed')
    if (!save('one') || !early() || !keep()) message.set('Not saved')
  }
  return (
    <Stack>
      <Text>{message()}</Text>
      <Button onPress={remove}>Remove</Button>
      <Button onPress={early}>Early</Button>
      <Button onPress={ignore}>Ignore</Button>
      <Button onPress={ask}>Ask</Button>
      <Button onPress={() => save('two')}>Call</Button>
      <Button onPress={() => db.insert('notes', { id: '5', fields: {} })}>Inline</Button>
      <Button onPress={() => online() && db.insert('notes', { id: '6', fields: {} })}>And</Button>
      <Button onPress={() => message.set(db.insert('notes', { id: '7', fields: {} }) ? 'Saved' : 'Not saved')}>Say</Button>
      <Button onPress={() => ['a', 'b'].forEach((id) => db.insert('notes', { id, fields: {} }))}>Each</Button>
    </Stack>
  )
}`

const swift = transform(SRC, { target: 'swift' })
const kotlin = transform(SRC, { target: 'kotlin' })

describe('the answer of insert and delete', () => {
  it('gives a function that returns it a type', () => {
    expect(swift.code).toContain('private func save(_ text: String) -> Bool { db.insert(')
    expect(swift.code).toContain('private func remove() -> Bool { db.delete("notes", id: "1") }')
    expect(swift.code).toContain('private func keep() -> Bool { secrets.write(')
    expect(swift.code).toContain('private func early() -> Bool {')
    expect(kotlin.code).toContain('fun early(): Boolean {')
  })

  it('lowers without a warning', () => {
    expect(swift.warnings).toEqual([])
    expect(kotlin.warnings).toEqual([])
  })

  it.skipIf(!isSwiftcAvailable())('compiles with swiftc, asked for or not', () => {
    const result = validateSwiftWithStubs(swift.code)
    expect(result.ok, result.error ?? '').toBe(true)
  })

  it.skipIf(!isKotlincAvailable())('compiles with kotlinc, asked for or not', () => {
    const result = validateKotlin(kotlin.code)
    expect(result.ok, result.error ?? '').toBe(true)
  })
})
