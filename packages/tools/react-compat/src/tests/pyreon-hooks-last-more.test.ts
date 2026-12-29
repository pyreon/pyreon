/**
 * The second table of `pyreon-hooks-last.test.ts`: hooks that listen, register or wait. What they have begun goes on when the
 * body runs again: the second key of a shortcut, a timer, an open file dialog.
 */
import type { VNodeChild } from '@pyreon/core'
import { useRouteAnnouncer } from '@pyreon/a11y/router'
import { useOidc } from '@pyreon/auth'
import { type EditorInstance, useEditorSignal } from '@pyreon/code'
import { useCommand, useCommands } from '@pyreon/command'
import { useCamera, useDeviceInfo, useEventListener, useFilePicker, useImagePicker, useUpdateEffect } from '@pyreon/hooks'
import { getActiveScopes, useHotkey, useHotkeyScope } from '@pyreon/hotkeys'
import { signal } from '@pyreon/reactivity'
import { createRouter, defineSearch, RouterProvider, useBlocker, useRouter, useSearch } from '@pyreon/router'
import { useStorage } from '@pyreon/storage'
import { hookRow as row, runHookRow } from '@pyreon/test-utils/compat'
import { useState } from '../index'
import { jsx as typedJsx } from '../jsx-runtime'

const jsx = typedJsx as (type: unknown, props: Record<string, unknown>) => VNodeChild

const press = (key: string): unknown => window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
const said = signal(0)
const drafts = { list: signal([1]), text: signal('[1]') }
const editor = { value: drafts.text } as unknown as EditorInstance

/** Choose a file in the dialog that is open. */
const choose = (): void => {
  const input = document.querySelector<HTMLInputElement>('body > input[type=file]')
  if (!input) throw new Error('The file dialog is closed.')
  Object.defineProperty(input, 'files', { value: [new File(['text'], 'a.png', { type: 'image/png' })] })
  input.dispatchEvent(new Event('change'))
}

const picker = (use: () => () => Promise<string | null>) => ({
  use,
  read: () => 'a picker',
  act: (pick: () => Promise<string | null>, log: string[]) => void pick().then((uri) => log.push(uri === null ? 'nothing' : uri.slice(0, 5))),
  later: choose,
  shown: 'a picker',
  log: ['blob:'],
})

const rows = [
  row('useHotkey with two keys', {
    use: (n, log) => useHotkey('g d', () => log.push(`goes ${n}`), { enabled: () => n > 1 }),
    read: () => null,
    act: () => press('g'),
    later: () => press('d'),
    shown: null,
    log: ['goes 3'],
  }),
  row('useHotkey, once', {
    use: (n, log) => useHotkey('k', () => log.push(`once ${n}`), { once: true }),
    read: () => null,
    act: () => press('k'),
    later: () => press('k'),
    shown: null,
    log: ['once 2'],
  }),
  row('useHotkey with other options', {
    use: (n, log) => useHotkey('j', () => log.push(`j ${n}`), { enabled: n === 2 }),
    read: () => null,
    act: () => press('j'),
    later: () => press('j'),
    shown: null,
    log: ['j 2'],
  }),
  // Two that make no such part: what they hold is counted, and the next run takes it before the last one gives it back.
  row('useHotkeyScope', {
    use: () => (useHotkeyScope('dialog'), getActiveScopes()),
    read: (scopes) => scopes().has('dialog'),
    later: () => {},
    shown: true,
  }),
  row('useStorage', {
    use: () => useStorage('said', { text: '' }),
    read: (cell) => cell(),
    act: (cell) => cell.set({ text: 'hello' }),
    later: () => {},
    shown: { text: 'hello' },
  }),
  row('useEventListener, once', {
    use: (n, log) => useEventListener('resize', () => void log.push(`once ${n}`), { once: true }),
    read: () => null,
    act: () => window.dispatchEvent(new Event('resize')),
    later: () => window.dispatchEvent(new Event('resize')),
    shown: null,
    log: ['once 2'],
  }),
  row('useUpdateEffect that saves a moment later', {
    use: (n, log) =>
      useUpdateEffect(
        () => said(),
        (value) => {
          const timer = setTimeout(() => log.push(`saves ${value} ${n}`), 50)

          return () => clearTimeout(timer)
        },
      ),
    read: () => said(),
    act: () => said.set(7),
    later: () => {},
    shown: 7,
    log: ['saves 7 2'],
  }),
  row('useCamera', picker(() => useCamera().capture)),
  row('useFilePicker', picker(() => useFilePicker().pick)),
  row('useImagePicker', picker(() => useImagePicker().pick)),
  row('useDeviceInfo', { use: () => useDeviceInfo(), kept: (device) => device.screen(), read: (device) => device.platform(), shown: 'web' }),
  row('useCommand, in a body that shows the list', {
    use: (n, log) => {
      const commands = useCommands()
      useCommand([
        { id: 'first', title: `First ${n}`, shortcut: 'f', run: () => void log.push(`first ${n}`) },
        { id: 'second', title: 'Second', run: () => void log.push(`second ${n}`) },
      ])

      return commands
    },
    read: (commands) => commands.commands().map(({ title }) => title),
    act: (commands) => commands.run('second'),
    later: () => press('f'),
    shown: ['First 3', 'Second'],
    log: ['second 2', 'first 3'],
  }),
  row('useCommand with a function', {
    use: (n, log) => {
      useCommand(() => ({ id: 'save', title: `Save ${said()}`, run: () => void log.push(`saves ${n}`) }))

      return useCommands()
    },
    read: (commands) => commands.commands().map(({ title }) => title),
    act: () => said.set(8),
    later: (commands) => commands.run('save'),
    shown: ['Save 8'],
    log: ['saves 3'],
  }),
  row('useEditorSignal, with a text that is not finished', {
    use: (n, log) =>
      useEditorSignal({
        editor,
        signal: drafts.list,
        serialize: JSON.stringify,
        parse: (text) => JSON.parse(text) as number[],
        onParseError: () => log.push(`not yet ${n}`),
      }),
    read: () => null,
    act: () => drafts.text.set('[1, 2'),
    later: (_, log) => log.push(drafts.text()),
    shown: null,
    log: ['not yet 2', '[1, 2'],
  }),
  row('useBlocker that is over', {
    use: (n, log) => ({ blocker: useBlocker(() => (log.push(`asks ${n}`), true)), router: useRouter() }),
    kept: ({ blocker }) => blocker,
    read: ({ router }) => router.currentRoute().path,
    act: async ({ blocker, router }) => {
      await router.push('/next')
      blocker.dispose()
    },
    later: ({ router }) => router.push('/next'),
    shown: '/next',
    log: ['asks 2'],
  }),
  row('useSearch of the router', {
    use: () => ({ search: useSearch<Record<string, string>>(), router: useRouter() }),
    kept: ({ search }) => search(),
    read: ({ search }) => ({ ...search() }),
    // Not a parameter of the page: it gets the same object again.
    act: ({ router }) => router.push('/?of-another=1'),
    shown: { of: 'the page' },
  }),
  row('useRouteAnnouncer', {
    use: (n, log) =>
      useRouteAnnouncer({ announceInitial: true, format: (to) => (log.push(`${to.path} ${n}`), '') }),
    read: () => null,
    shown: null,
    log: ['/ 0'],
  }),
  row('useOidc', {
    use: (n, log) =>
      useOidc({
        issuer: 'https://login.test',
        clientId: 'app',
        redirectUri: 'http://localhost/back',
        fetch: () => (log.push(`asks ${n}`), new Promise(() => {})),
      }),
    read: (session) => session.status(),
    act: (session) => void session.signIn(),
    later: () => {},
    shown: 'signingIn',
    log: ['asks 2'],
  }),
]

describe('what a hook of Pyreon has begun goes on over the runs of a body', () => {
  it.each(rows)('%s', (_name, of) => {
    const page = (): null => null
    const router = createRouter({ routes: [{ path: '/', component: page, search: defineSearch(() => ({ of: 'the page' })) }, { path: '/next', component: page }], url: '/' })

    return runHookRow({ useState, jsx }, of, (children) => jsx(RouterProvider, { router, children }))
  })
})
