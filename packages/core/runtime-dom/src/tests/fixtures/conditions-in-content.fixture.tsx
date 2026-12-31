/** Compiled by the real transform, for `conditions-in-content.browser.test.tsx`: conditions and props that are one signal. */
import { ErrorBoundary } from '@pyreon/core'
import { computed, type Signal } from '@pyreon/reactivity'
import { Transition } from '../../index'

export interface User {
  name: string
  isAdmin: boolean
}

interface Props {
  user: Signal<User | null>
}

const Title = (props: { text: string }) => <h2 title={props.text}>{props.text}</h2>

function Badge(props: { isAdmin: boolean }) {
  return <p>{props.isAdmin ? <b>Admin</b> : <i>Guest</i>}</p>
}

/** The conditions compile to a direct subscription: a test that is one signal or computed, with fixed elements. */
export function Details(props: Props) {
  const isAdmin = computed(() => props.user()!.isAdmin)
  const name = computed(() => props.user()!.name)

  return (
    <div>
      <Title text={name()} />
      <p>{isAdmin() ? <b>Admin</b> : <i>Guest</i>}</p>
      <p>{isAdmin() && <u>May delete</u>}</p>
      <Badge isAdmin={isAdmin()} />
    </div>
  )
}

export function LeavingCard(props: Props) {
  return (
    <Transition name="card" show={() => props.user() !== null}>
      <section>
        <Details user={props.user} />
      </section>
    </Transition>
  )
}

/** The condition reads a signal of its own, which changes with the one that takes the content away. */
export function LeavingSaved(props: { message: Signal<string> }) {
  return (
    <Transition name="card" show={() => props.message() !== ''}>
      <section>{props.message() ? <b>Saved</b> : <i>Nothing to save</i>}</section>
    </Transition>
  )
}

const failed = (error: unknown) => <strong>{(error as Error).message}</strong>

/** One part each, so that each has to reach the boundary by itself. */
export const PARTS = {
  ternary: (props: Props) => {
    const isAdmin = computed(() => props.user()!.isAdmin)

    return <ErrorBoundary fallback={failed}><p>{isAdmin() ? <b>Admin</b> : <i>Guest</i>}</p></ErrorBoundary>
  },
  and: (props: Props) => {
    const isAdmin = computed(() => props.user()!.isAdmin)

    return <ErrorBoundary fallback={failed}><p>{isAdmin() && <b>Admin</b>}</p></ErrorBoundary>
  },
  'text of a component': (props: Props) => {
    const name = computed(() => props.user()!.name)
    const Shows = (own: { text: string }) => <h2>{own.text}</h2>

    return <ErrorBoundary fallback={failed}><Shows text={name()} /></ErrorBoundary>
  },
}
