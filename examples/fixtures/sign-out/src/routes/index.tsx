import { announce } from '@pyreon/a11y'
import { onMount, onUnmount } from '@pyreon/core'
import { useHead } from '@pyreon/head'
import { useMutation, useQuery } from '@pyreon/query'
import { createSyncStoragePersister, PersistQueryClientProvider } from '@pyreon/query/persist'
import { signal } from '@pyreon/reactivity'
import { useLoaderData, useRouter } from '@pyreon/router'
import { connectViaBroadcastChannel, persistViaIndexedDB } from '@pyreon/sync/yjs'
import { toast } from '@pyreon/toast'
import { late } from '../late'
import { basket, can, commands, http, lastSeen, memo, plan, planText, queryClient, stored, theme, typed, uploader, useCart, useProfile } from '../state'
import { SignOutButtons } from '../SignOutButtons'

interface Mine {
  user: string
  text: string
}

/** Puts the user into everything that can hold one. */
async function fill(user: string): Promise<void> {
  useProfile().store.name.set(user)
  useCart().owner.set(user)
  can.set({ [`read.${user}`]: true })
  for (const [place, of] of Object.entries(stored)) of().set(`${user}'s ${place}`)
  theme().set('dark')
  planText.insert(0, `${user}'s plan`)
  await commands.run('save')
  toast(`Welcome ${user}`, { duration: 0 })
  announce(`${user} signed in`)
  lastSeen.set(await http.get('/api/me?part=http').text())
}

/** Work whose answer arrives when somebody else is signed in. */
function startLateWork(user: string, router: ReturnType<typeof useRouter>, save: () => void): void {
  uploader.add([new File([user], `${user}.txt`)])
  void useProfile().store.loadPlan()
  void useCart().loadNote()
  void queryClient.fetchQuery({ queryKey: ['late'], queryFn: () => late('late query') }).then(lastSeen.set, () => {})
  void http.get('/api/me?part=late%20http&ms=4000').text().then(lastSeen.set, () => {})
  save()
  void router.push('/slow')
}

const persister = signal<ReturnType<typeof createSyncStoragePersister> | null>(null)

export default function HomePage() {
  const mine = useLoaderData<Mine>()
  // The login page sets no title of its own.
  useHead(() => ({ title: `${mine().user}'s page` }))
  onMount(() => {
    persister.set(createSyncStoragePersister({ storage: localStorage, throttleTime: 0 }))
    const saved = persistViaIndexedDB(plan, 'plan')
    const tabs = connectViaBroadcastChannel(plan, 'plan')
    void saved.whenSynced.then(() => fill(mine().user), () => {}) // Left before it was loaded: nothing to fill.

    return () => {
      void saved.dispose()
      tabs.disconnect()
    }
  })

  return (
    <main data-testid="home-page">
      <h1>{mine().text}</h1>
      {() => {
        const to = persister()

        return to ? (
          <PersistQueryClientProvider client={queryClient} persistOptions={{ persister: to }}>
            <Data />
          </PersistQueryClientProvider>
        ) : null
      }}
    </main>
  )
}

function Data() {
  const mine = useLoaderData<Mine>()
  const router = useRouter()
  const me = useQuery(() => ({ queryKey: ['me'], queryFn: () => http.get('/api/me?part=query').text() }))
  const save = useMutation({ mutationFn: () => late('late mutation'), onSuccess: lastSeen.set })
  const { store } = useProfile()
  const cart = useCart()
  const notes = Object.values(typed).map((of) => of())
  // Saves what is typed so far when the page leaves, also when it leaves because of the sign-out.
  onUnmount(() => {
    for (const note of notes) note.set(`${mine().user}'s last words`)
  })
  onMount(() => commands.register({ id: 'open', title: `Open ${mine().user}'s file`, run: () => {} }))

  return (
    <div>
      <ul data-testid="data">
        <li>query: {me.data()}</li>
        <li>http: {lastSeen()}</li>
        <li>store: {store.name()} {store.plan()}</li>
        <li>model: {cart.owner()} {cart.note()}</li>
        <li>permissions: {can.granted().join()}</li>
        <li>
          stored: {stored.local()()}, {stored.session()()}, {stored.cookie()()}, {stored.database()()}
        </li>
        <li data-testid="basket">
          basket: {basket().join()}, memo: {memo()}
        </li>
        <li>theme: {theme()()}</li>
        <li>document: {planText()}</li>
        <li>commands: {commands.commands().map((c) => c.title).join()} / {commands.recents().join()}</li>
        <li>uploads: {uploader.files().map((f) => f.name).join()}</li>
      </ul>
      <button
        type="button"
        data-testid="buy"
        onClick={() => {
          basket.update((all) => [...all, mine().user])
          memo.set(`${mine().user}'s memo`)
        }}
      >
        Buy
      </button>
      <SignOutButtons />
      <button type="button" data-testid="late-work" onClick={() => startLateWork(mine().user, router, save.mutate)}>
        Start late work
      </button>
    </div>
  )
}
