import { useLoaderData } from '@pyreon/router'

export default function OwnCookiePage() {
  const user = useLoaderData<string | null>()

  return <main data-testid="own-cookie-page">{user() === null ? 'Nobody is signed in' : `${user()}'s own page`}</main>
}
