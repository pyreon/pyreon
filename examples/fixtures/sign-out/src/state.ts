import { createCommands } from '@pyreon/command'
import { createHttp } from '@pyreon/http'
import { createPermissions } from '@pyreon/permissions'
import { QueryClient } from '@pyreon/query'
import { registerReset, signal } from '@pyreon/reactivity'
import { model } from '@pyreon/state-tree'
import { useCookie, useIndexedDB, useSessionStorage, useStorage } from '@pyreon/storage'
import { defineStore } from '@pyreon/store'
import { createYjsDoc, syncedText } from '@pyreon/sync/yjs'
import { createUploader } from '@pyreon/upload'
import { late } from './late'

/** Module-level state of every kind, as an app writes it: nothing here says how it is cleared. */
export const queryClient = new QueryClient()
export const http = createHttp()
export const can = createPermissions()

export const useProfile = defineStore('profile', () => {
  const name = signal('')
  const plan = signal('')

  return {
    name,
    plan,
    /** Writes when the answer is there, whoever is signed in by then. */
    loadPlan: async () => plan.set(await late('late store')),
  }
})

/** Written by the server for each page it renders. */
export const useNotice = defineStore('notice', () => ({ text: signal('') }))

const Cart = model({ state: { owner: '', note: '' } }).actions((self) => ({
  async loadNote() {
    self.note.set(await late('late model'))
  },
}))
export const useCart = Cart.asHook('cart')

/** On disk, in each of the places a browser has. The last one belongs to the browser, not to a user. */
export const stored = {
  local: () => useStorage('draft', ''),
  session: () => useSessionStorage('tab', ''),
  cookie: () => useCookie('visited', ''),
  database: () => useIndexedDB('article', '', { debounceMs: 0 }),
}
/** Written to the disk a moment after the last key, in each place that can wait. */
export const typed = {
  local: () => useStorage('typed', '', { writeDebounceMs: 100 }),
  session: () => useSessionStorage('typed', '', { writeDebounceMs: 100 }),
  database: () => useIndexedDB('typed', ''),
}
/** Made here, not in a component: the variable is the only way to it, so it serves one user after the other. */
export const basket = useStorage<string[]>('basket', [])
export const memo = useStorage('memo', '', { writeDebounceMs: 100 })
export const theme = () => useStorage('theme', 'light', { perUser: false })

export const plan = createYjsDoc()
export const planText = syncedText(plan, 'body')

export const commands = createCommands({ recents: {} })
commands.register({ id: 'save', title: 'Save', run: () => {} })

export const uploader = createUploader({
  transport: { upload: () => late('late upload') },
  onDone: (_, answer) => lastSeen.set(String(answer)),
})

/** State of the app's own: the one thing it has to name itself. */
export const lastSeen = signal('')
registerReset(() => lastSeen.set(''))
