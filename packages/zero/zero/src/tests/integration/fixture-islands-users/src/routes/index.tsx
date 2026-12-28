import { resetScope } from '@pyreon/reactivity'
import { useLoaderData } from '@pyreon/router'

function signOut(): Promise<void> {
  document.cookie = 'user=; Path=/; Max-Age=0'

  return resetScope('user')
}

export default function Home() {
  const user = useLoaderData<string>()

  return (
    <main data-testid="home">
      <h1>Home of {user()}</h1>
      <button type="button" onClick={signOut}>
        Sign out
      </button>
    </main>
  )
}
