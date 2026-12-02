import { h } from '@pyreon/core'
import { useLoaderData } from '@pyreon/router'

// A package the build process loaded first: the first bundle chunk is its
// allowed second copy, the next chunk is a THIRD copy and must fail the page.
export const loader = async () => {
  const a = await import('../lazy/third-a')
  const b = await import('../lazy/third-b')
  return { label: `${a.label}, ${b.label}` }
}

export default function Third() {
  const data = useLoaderData<{ label: string }>()
  return h('p', null, () => data().label)
}
