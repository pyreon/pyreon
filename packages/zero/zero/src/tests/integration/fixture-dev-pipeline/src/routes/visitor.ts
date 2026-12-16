import { h } from '@pyreon/core'
import { useLoaderData } from '@pyreon/router'

// #5173: the page's server loader reads the visitor's session through its
// `request`, on a page load and on a data request alike.
export default function Visitor() {
  const data = useLoaderData<{ user: string | null }>()

  return h('p', { id: 'visitor' }, () => `user:${data()?.user ?? 'none'}`)
}
