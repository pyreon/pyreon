import { useLoaderData } from '@pyreon/router'

export async function loader() {
  return { from: 'panel index' }
}

export default function Page() {
  const data = useLoaderData<{ from: string }>()

  return <p data-testid="panel-index">{data()?.from}</p>
}
