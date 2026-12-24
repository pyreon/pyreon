import { h } from '@pyreon/core'

export const renderMode = 'ssg'

export const getStaticPaths = () => {
  if (process.env.PYREON_TEST_BROKEN_PAGE === '1') throw new Error('PATHS_FAILED')
  if (process.env.PYREON_TEST_BROKEN_PAGE === 'empty') return []

  return [{ params: { slug: 'one' } }]
}

export default function Post() {
  return h('main', null, h('h1', null, 'POST_PAGE'))
}
