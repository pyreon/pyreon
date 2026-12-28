import { useLoaderData } from '@pyreon/router'
import { late } from '../late'

/** Pays no attention to its signal: the answer comes, whatever happened since. */
export const loader = () => late('late loader')

export default function SlowPage() {
  const data = useLoaderData<string>()

  return <main data-testid="slow-page">{data()}</main>
}
