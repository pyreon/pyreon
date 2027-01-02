/** What a page has started goes on when the page leaves, and what ends it: the web's side of the corpus. */
import { h, onMount } from '@pyreon/core'
import { effect, resetScope, signal } from '@pyreon/reactivity'
import { mount } from '@pyreon/runtime-dom'
import ts from 'typescript'
import { afterEach, describe, expect, it } from 'vitest'
import { QueryClient, QueryClientProvider, useMutation } from '../index'
import { PAGES, STORIES, type Step } from './native-goes-on-corpus'

const said: string[] = []
let waiting: { yes: () => void; no: (error: Error) => void }[] = []
const ask = (): Promise<void> => new Promise((yes, no) => waiting.push({ yes, no }))
const answer = (settle: (one: (typeof waiting)[number]) => void): void => waiting.splice(0).forEach(settle)

const modules: Record<string, object> = {
  '@pyreon/core': { onMount },
  '@pyreon/hooks': { useAuth: () => ({ signOut: () => void resetScope('user') }) },
  '@pyreon/http': { createHttp: () => ({ endpoint: () => Object.assign(ask, { mutation: () => ({ mutationFn: ask }) }) }) },
  '@pyreon/primitives': { Text: 'span' },
  '@pyreon/query': { useMutation },
  '@pyreon/reactivity': { effect, signal },
}

const pages = {} as Record<string, () => void>

const js = ts.transpileModule(PAGES, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, jsxFactory: 'h' },
}).outputText

new Function('exports', 'require', 'h', 'console', js)(pages, (name: string) => modules[name], h, { log: (line: string) => said.push(line) })

const wait = (): Promise<void> => new Promise((done) => setTimeout(done, 5))

async function run(page: string, steps: readonly Step[]): Promise<string[]> {
  said.length = 0
  pages.release!()
  const client = new QueryClient()
  const leave = mount(h(QueryClientProvider, { client }, h(pages[page] as never, null)), document.createElement('div'))
  const play: Record<Step, () => unknown> = {
    press: pages.press!,
    leave,
    cover: leave,
    answer: () => answer((one) => one.yes()),
    fail: () => answer((one) => one.no(new Error('refused'))),
    'sign out': () => resetScope('user'),
    clear: () => client.clear(),
  }
  for (const step of steps) {
    await play[step]()
    await wait()
  }
  if (!steps.includes('leave') && !steps.includes('cover')) leave()

  return [...said]
}

describe('what a page has started goes on without it', () => {
  afterEach(() => answer((one) => one.yes()))

  it.each(Object.entries(STORIES))('%s', async (_name, { page, steps, says }) => {
    expect(await run(page, steps)).toEqual(says)
  })
})
