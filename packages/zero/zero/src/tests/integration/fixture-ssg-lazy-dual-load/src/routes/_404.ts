import { h } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'

export default async function NotFound(): Promise<VNodeChild> {
  const { label } = await import('../lazy/notfound-probe')
  return h('p', { id: 'probe' }, label)
}
