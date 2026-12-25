/** The page `../no-users.browser.test.ts` loads into a frame: a store, a draft that is saved, and a sign-out. */
import { batch, effect, resetScope, signal } from '@pyreon/reactivity'
import { defineStore } from '@pyreon/store'
import { useSessionStorage, useStorage } from '../../index'

const useAccount = defineStore('account', () => ({ name: signal('nobody') }))

/** What the test does on the page. */
export interface AccountPage {
  /** `savesOn`: a timer of the app saves the draft for as long as the document is there. */
  signIn(name: string, savesOn?: boolean): void
  signOut(): Promise<void>
  name(): string
}

const draft = (): ReturnType<typeof useStorage<string>> => useStorage('draft', '')
const step = (): ReturnType<typeof useSessionStorage<string>> => useSessionStorage('step', '')
const app = document.createElement('main')
document.body.append(app)

effect(() => void (app.textContent = `${useAccount().store.name()} wrote ${draft()()}`))

const page: AccountPage = {
  signIn(name, savesOn = false) {
    batch(() => {
      useAccount().store.name.set(name)
      draft().set(`by ${name}`)
      step().set(`of ${name}`)
    })
    const saved = draft()
    if (savesOn) setInterval(() => saved.set(`late, by ${name}`), 1)
  },
  signOut: () => resetScope('user'),
  name: () => useAccount().store.name(),
}

Object.assign(globalThis, { page })
