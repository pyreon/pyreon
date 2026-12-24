import { redirect } from '@pyreon/router'
import { defineAction, Form } from '@pyreon/zero/actions'
import { isServer } from '@pyreon/reactivity'
import { getSession } from '@pyreon/zero/session'
import { useNotice } from '../state'

export const signIn = defineAction(async ({ request, formData }) => {
  await getSession<{ userId: string }>({ request }).set('userId', String(formData?.get('name')))
  throw redirect('/')
})

export default function LoginPage() {
  const { store } = useNotice()
  if (isServer) store.text.set('From the server')

  return (
    <main data-testid="login-page">
      <h1>Sign in</h1>
      <p data-testid="notice">{store.text()}</p>
      <Form action={signIn}>
        <input name="name" data-testid="name" />
        <button type="submit" data-testid="sign-in">Sign in</button>
      </Form>
    </main>
  )
}
