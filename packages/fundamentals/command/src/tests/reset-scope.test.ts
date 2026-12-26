/** `resetScope('user')`: what a user ran, typed and found is gone, the commands of the app stay. */
import { resetScope } from '@pyreon/reactivity'
import { _resetState } from '@pyreon/reactivity/internal'
import { describe, expect, it, vi } from 'vitest'
import { createCommands } from '../commands'
import { createPalette } from '../palette'
import type { Command } from '../types'

const cmd = (id: string, extra?: Partial<Command>): Command => ({ id, title: id, run: () => {}, ...extra })

function memory(saved: string[]) {
  return { get: () => saved, set: (ids: string[]) => void (saved = ids), saved: () => saved }
}

describe('resetScope()', () => {
  it('clears the recents, in their storage too, and keeps the commands', async () => {
    const storage = memory(['open-ada'])
    const commands = createCommands({ recents: { storage } })
    commands.register(cmd('save'))
    await commands.run('save')
    expect(commands.recents()).toEqual(['save', 'open-ada'])
    await resetScope('user')
    expect(commands.recents()).toEqual([])
    expect(storage.saved()).toEqual([])
    expect(commands.commands().map((c) => c.id)).toEqual(['save'])
  })

  it('perUser: false keeps the recents at a sign-out, a test clears them', async () => {
    const commands = createCommands({ recents: { perUser: false } })
    commands.register(cmd('save'))
    await commands.run('save')
    await resetScope('user')
    expect(commands.recents()).toEqual(['save'])
    await resetScope('test')
    expect(commands.recents()).toEqual([])
  })

  it('closes an open palette and forgets the query, the answers, and one still on its way', async () => {
    const answers: ((found: Command[]) => void)[] = []
    const commands = createCommands()
    commands.register(cmd('people', { children: () => new Promise<Command[]>((r) => answers.push(r)) }))
    const palette = createPalette({ commands, hotkey: false, debounceMs: 0 })
    palette.open('people')
    await vi.waitFor(() => expect(answers).toHaveLength(1))
    answers[0]!([cmd("Ada's sister")])
    await vi.waitFor(() => expect(palette.results().map((r) => r.id)).toEqual(["Ada's sister"]))
    palette.setQuery('ada')
    await vi.waitFor(() => expect(answers).toHaveLength(2))
    await resetScope('user')
    expect([palette.isOpen(), palette.query(), palette.page()]).toEqual([false, '', []])

    palette.open('people')
    expect(palette.results()).toEqual([])
    answers[1]!([cmd("Ada's brother")])
    await new Promise((r) => setTimeout(r, 5))
    expect(palette.results()).toEqual([])
    palette.dispose()
  })

  it('reaches both when the app kept only parts of them, and lets go of what nobody uses', async () => {
    const held = (): number => _resetState().own?.length ?? 0
    const before = held()
    const { recents, run, query, setQuery } = (() => {
      const commands = createCommands()
      commands.register(cmd('save'))
      const palette = createPalette({ commands, hotkey: false })

      return { recents: commands.recents, run: commands.run, query: palette.query, setQuery: palette.setQuery }
    })()
    await run('save')
    setQuery('ada')
    ;(() => {
      for (let i = 0; i < 20; i++) createPalette({ commands: createCommands(), hotkey: false })
    })()
    await new Promise((r) => setTimeout(r))
    globalThis.gc!()
    await resetScope('user')
    expect([recents(), query()]).toEqual([[], ''])
    createCommands()
    expect(held()).toBeLessThan(before + 10)
  })

  it('a command that signs out can be run from the palette', async () => {
    const commands = createCommands()
    commands.register(cmd('sign-out', { run: () => resetScope('user') }))
    const palette = createPalette({ commands, hotkey: false })
    palette.open()
    await palette.runActive()
    expect([palette.isOpen(), palette.error(), palette.status()]).toEqual([false, undefined, 'idle'])
    expect(commands.recents()).toEqual([])
    palette.dispose()
  })
})
