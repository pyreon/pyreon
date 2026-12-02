import { h } from '@pyreon/core'
import { useLoaderData } from '@pyreon/router'

// A real duplicate inside the bundle: two lazy chunks each carry a copy of a
// package the build process never loaded (as a pre-bundled dependency would
// carry its own `@pyreon/core`). The second must fail the page.
export const loader = async () => {
  const a = await import('../lazy/dup-a')
  const b = await import('../lazy/dup-b')
  return { label: `${a.label}, ${b.label}` }
}

export default function Home() {
  const data = useLoaderData<{ label: string }>()
  return h('p', null, () => data().label)
}
