import { useLoaderData } from '@pyreon/router'

export async function loader() {
  return { from: 'deep index' }
}

export default function Page() {
  const data = useLoaderData<{ from: string }>()

  return <p data-testid="deep-index">{data()?.from}</p>
}
