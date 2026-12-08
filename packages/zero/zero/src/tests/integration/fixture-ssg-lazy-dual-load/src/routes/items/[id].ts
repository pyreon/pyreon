import { h } from '@pyreon/core'
import { useParams } from '@pyreon/router'

export const getStaticPaths = async () => {
  await import('../../lazy/paths-probe')
  return [{ params: { id: 'a' } }]
}

export default function Item() {
  const params = useParams<{ id: string }>()
  return h('p', null, () => `item ${params.id}`)
}
