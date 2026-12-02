import { h } from '@pyreon/core'
import { useLoaderData } from '@pyreon/router'

export const loader = async () => {
  const { label } = await import('../lazy/render-probe')
  return { label }
}

export default function Home() {
  const data = useLoaderData<{ label: string }>()
  return h('main', null, h('p', { id: 'probe' }, () => data().label))
}
