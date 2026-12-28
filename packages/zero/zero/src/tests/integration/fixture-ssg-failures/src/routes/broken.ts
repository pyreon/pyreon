import { h } from '@pyreon/core'

export const loader = async () => {
  if (process.env.PYREON_TEST_BROKEN_PAGE === '1') throw new Error('BROKEN_LOADER_FAILED')

  return {}
}

export default function Broken() {
  return h('main', null, h('h1', null, 'BROKEN_PAGE'))
}
