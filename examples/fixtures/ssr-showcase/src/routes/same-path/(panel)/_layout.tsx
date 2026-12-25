import { RouterView, useLoaderData } from '@pyreon/router'

export async function loader() {
  return { from: 'panel layout' }
}

export function layout() {
  const data = useLoaderData<{ from: string }>()

  return (
    <section>
      <p data-testid="panel-layout">{data()?.from}</p>
      <RouterView />
    </section>
  )
}
