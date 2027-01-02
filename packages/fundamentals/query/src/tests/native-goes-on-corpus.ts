/**
 * What a page has started when it leaves, and what ends it.
 *
 * One source for three platforms: the web runs it in `goes-on.test.ts`, SwiftUI and Compose in
 * `native-async-goes-on.test.ts` of `@pyreon/native-compiler`. The user signs out with `resetScope('user')` on the web
 * and with `auth.signOut()` natively, so the web test gives `useAuth` that meaning.
 */
export const PAGES = `import { onMount } from '@pyreon/core'
import { useAuth } from '@pyreon/hooks'
import { createHttp } from '@pyreon/http'
import { Text } from '@pyreon/primitives'
import { useMutation } from '@pyreon/query'
import { effect, signal } from '@pyreon/reactivity'

type User = { id: string }
const api = createHttp({ baseUrl: 'https://api.example.com' })
const put = api.endpoint('PUT /note')
const presses = signal(0)
export function press() { presses.set(presses() + 1) }
export function release() { presses.set(0) }
function say(text: string) { console.log(text) }

export function Save() {
  const edited = signal(true)
  const save = useMutation({
    ...put.mutation(),
    onSuccess: () => { edited.set(false); say('options success') },
    onError: () => { edited.set(true); say('options error') },
    onSettled: () => { say('options settled') },
  })
  effect(() => {
    if (presses() > 0) save.mutate({}, { onSuccess: () => { edited.set(false); say('call success') }, onError: () => { say('call error') }, onSettled: () => { say('call settled') } })
  })
  return <Text>{edited() ? 'edited' : 'saved'}</Text>
}

export function Shared() {
  const save = useMutation({ ...put.mutation(), perUser: false, onSuccess: () => { say('options success') }, onSettled: () => { say('options settled') } })
  effect(() => { if (presses() > 0) save.mutate({}) })
  return <Text>shared</Text>
}

export function SignsOut() {
  const auth = useAuth<User>()
  const save = useMutation({ ...put.mutation(), onSuccess: () => { auth.signOut(); say('last line') }, onSettled: () => { say('options settled') } })
  effect(() => { if (presses() > 0) save.mutate({}, { onSuccess: () => { say('call success') } }) })
  return <Text>out</Text>
}

export function SignsOutAndGoesOn() {
  const auth = useAuth<User>()
  const save = useMutation({ ...put.mutation(), perUser: false, onSuccess: () => { auth.signOut(); say('last line') }, onSettled: () => { say('options settled') } })
  const leave = async () => {
    await save.mutateAsync({})
    say('went on')
  }
  effect(() => { if (presses() > 0) leave() })
  return <Text>out</Text>
}

export function Awaited() {
  const told = signal(false)
  const save = useMutation(put.mutation())
  const send = async () => {
    try {
      await save.mutateAsync({})
      told.set(true)
      say('saved')
    } catch {
      say('ended')
    }
  }
  effect(() => { if (presses() > 0) send() })
  return <Text>{told() ? 'told' : 'waits'}</Text>
}

export function Handler() {
  const sent = signal(false)
  const send = async () => {
    await put({})
    sent.set(true)
    say('went on')
  }
  effect(() => { if (presses() > 0) send() })
  return <Text>{sent() ? 'sent' : 'waits'}</Text>
}

export function HandlerSignsOut() {
  const auth = useAuth<User>()
  const leave = async () => {
    await put({})
    auth.signOut()
    say('last line')
  }
  effect(() => { if (presses() > 0) leave() })
  return <Text>out</Text>
}

export function Mounted() {
  const ready = signal(false)
  onMount(async () => {
    await put({})
    ready.set(true)
    say('went on')
  })
  return <Text>{ready() ? 'ready' : 'waits'}</Text>
}
`

/** `cover`: another page is pushed over it, which the web and Android do by taking it away. */
export type Step = 'press' | 'leave' | 'cover' | 'answer' | 'fail' | 'sign out' | 'clear'

export interface Story {
  readonly page: 'Save' | 'Shared' | 'SignsOut' | 'SignsOutAndGoesOn' | 'Awaited' | 'Handler' | 'HandlerSignsOut' | 'Mounted'
  readonly steps: readonly Step[]
  /** Every line that is said, in order. */
  readonly says: readonly string[]
  /** Where the native targets say less than the web: `client.clear()` also ends the mutations of pages that have gone. */
  readonly native?: readonly string[]
}

const OPTIONS = ['options success', 'options settled']
const CALL = ['call success', 'call settled']

export const STORIES: Readonly<Record<string, Story>> = {
  'the page is there': { page: 'Save', steps: ['press', 'answer'], says: [...OPTIONS, ...CALL] },
  'the page has left': { page: 'Save', steps: ['press', 'leave', 'answer'], says: OPTIONS },
  'the page has left before it fails': { page: 'Save', steps: ['press', 'leave', 'fail'], says: ['options error', 'options settled'] },
  'another page covers it': { page: 'Save', steps: ['press', 'cover', 'answer'], says: OPTIONS },
  'the user signs out on the page': { page: 'Save', steps: ['press', 'sign out', 'answer'], says: [] },
  'the user signs out after the page has left': { page: 'Save', steps: ['press', 'leave', 'sign out', 'answer'], says: [] },
  'the user signs out before it fails': { page: 'Save', steps: ['press', 'leave', 'sign out', 'fail'], says: [] },
  'the user signs out, then the page saves again': { page: 'Save', steps: ['press', 'sign out', 'press', 'answer'], says: [...OPTIONS, ...CALL] },
  'it belongs to no user': { page: 'Shared', steps: ['press', 'leave', 'sign out', 'answer'], says: OPTIONS },
  'its own callback signs the user out': { page: 'SignsOut', steps: ['press', 'answer'], says: ['last line'] },
  'its own callback signs the user out, and it has `perUser: false`': { page: 'SignsOutAndGoesOn', steps: ['press', 'answer'], says: ['last line', 'options settled', 'went on'] },
  'a handler awaits it': { page: 'Awaited', steps: ['press', 'leave', 'answer'], says: ['saved'] },
  'a handler awaits it, and the user signs out': { page: 'Awaited', steps: ['press', 'leave', 'sign out', 'answer'], says: ['ended'] },
  'the cache is cleared on the page': { page: 'Save', steps: ['press', 'clear', 'answer'], says: [...OPTIONS, ...CALL] },
  'the cache is cleared after the page has left': { page: 'Save', steps: ['press', 'leave', 'clear', 'answer'], says: OPTIONS, native: [] },
  'an async handler': { page: 'Handler', steps: ['press', 'leave', 'answer'], says: ['went on'] },
  'an async handler signs the user out': { page: 'HandlerSignsOut', steps: ['press', 'answer'], says: ['last line'] },
  'an async onMount': { page: 'Mounted', steps: ['leave', 'answer'], says: ['went on'] },
}
