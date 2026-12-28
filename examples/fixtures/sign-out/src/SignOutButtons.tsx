import { useMutation } from '@pyreon/query'
import { resetScope } from '@pyreon/reactivity'
import { redirect, useRouter } from '@pyreon/router'
import { defineAction, Form } from '@pyreon/zero/actions'
import { getSession } from '@pyreon/zero/session'
import { http, lastSeen } from './state'

export const signOut = defineAction(async ({ request }) => {
  await getSession({ request }).destroy()
  throw redirect('/login')
})

/** Each way an app signs out. */
export function SignOutButtons() {
  const router = useRouter()
  const endSession = async () => {
    await http.delete('/api/session')
    await resetScope('user')
  }
  // A reset ends every mutation of the user. This one goes on, to navigate.
  const thenNavigate = useMutation({ mutationFn: endSession, onSuccess: () => router.replace('/login'), perUser: false })
  const inside = useMutation({
    mutationFn: async () => {
      await endSession()
      await router.replace('/login')
    },
  })
  const other = useMutation({ mutationFn: () => fetch('/api/me?part=save&ms=2000').then((r) => r.text()), onSuccess: lastSeen.set })

  return (
    <div>
      <Form action={signOut}>
        <button type="submit" data-testid="by-form">Form</button>
      </Form>
      <button type="button" data-testid="by-action" onClick={() => void signOut()}>Action</button>
      <button type="button" data-testid="by-mutation" onClick={() => thenNavigate.mutate()}>Mutation, onSuccess</button>
      <button type="button" data-testid="by-mutation-inside" onClick={() => inside.mutate()}>Mutation</button>
      <button
        type="button"
        data-testid="by-request"
        onClick={async () => {
          await fetch('/api/session', { method: 'DELETE' })
          void router.push('/login')
        }}
      >
        Request of the app
      </button>
      <button
        type="button"
        data-testid="by-reset"
        onClick={async () => {
          await fetch('/api/session', { method: 'DELETE' })
          void resetScope('user')
          void router.push('/login')
        }}
      >
        Reset without await
      </button>
      <button type="button" data-testid="other-mutation" onClick={() => other.mutate()}>Save</button>
      <p data-testid="mutation-errors">
        {String(thenNavigate.error() ?? '')}
        {String(inside.error() ?? '')}
        {String(other.error() ?? '')}
      </p>
    </div>
  )
}
