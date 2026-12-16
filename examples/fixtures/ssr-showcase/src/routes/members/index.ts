import { h } from '@pyreon/core'
import { useLoaderData } from '@pyreon/router'

export default function MembersIndex() {
  const data = useLoaderData<{ secret: string }>()
  return h('p', { 'data-testid': 'members-secret' }, () => data()?.secret ?? 'none')
}
