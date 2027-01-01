/** Resources, `<Suspense>` and `<ErrorBoundary>`. */
import { createSignal, createResource, Suspense, ErrorBoundary, Show, For, onMount, onCleanup } from 'solid-js'

export const log = []
const wait = (v, ms = 8) => new Promise((r) => setTimeout(() => r(v), ms))
const [id, setId] = createSignal(1)
const [bad, setBad] = createSignal(false)
const loadUser = async (i) => { log.push('ask ' + i); return wait({ name: 'user' + i, posts: ['p' + i] }) }
const loadOrders = async (n) => { log.push('orders ' + n); return wait([n + '-o1']) }
const Name = (props) => <b>{props.user()?.name}</b>

const Orders = () => {
  const [user] = createResource(id, loadUser)
  const [orders] = createResource(() => user()?.name, loadOrders)
  return <ul><For each={orders()}>{(o) => <li>{o}</li>}</For></ul>
}

const Late = () => { onMount(() => log.push('late mounted')); onCleanup(() => log.push('late gone')); return <i>late</i> }
const Risky = () => { const [r] = createResource(bad, async () => { throw new Error('no') }); return <s>{r() ?? 'fine'}</s> }

export default function App() {
  const [user] = createResource(id, loadUser)
  return <div>
    <Suspense fallback={<p>wait</p>}><p>{user()?.name}</p><Name user={user} /><Late /></Suspense>
    <p>{user.loading ? 'loading' : 'ready'} {user.state}</p>
    <Suspense fallback="orders…"><Orders /></Suspense>
    <ErrorBoundary fallback={(e) => <em>{e.message}</em>}><Suspense fallback="r"><Risky /></Suspense></ErrorBoundary>
    <Show when={user()}>{(u) => <q>{u().posts.join()}</q>}</Show>
  </div>
}

const nothing = () => {}
export const steps = [['loaded', nothing], ['asks again', () => setId(2)], ['loaded 2', nothing], ['fails', () => setBad(true)], ['failed', nothing]]
