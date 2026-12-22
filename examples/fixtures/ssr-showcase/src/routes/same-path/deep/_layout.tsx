import { RouterView, useLoaderData } from '@pyreon/router'

export async function loader() {
  return { from: 'deep layout' }
}

export function layout() {
  const data = useLoaderData<{ from: string }>()

  return (
    <section>
      <p data-testid="deep-layout">{data()?.from}</p>
      <RouterView />
    </section>
  )
}
