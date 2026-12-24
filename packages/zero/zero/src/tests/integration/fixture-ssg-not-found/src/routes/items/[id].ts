import { h } from '@pyreon/core'
import { notFound } from '@pyreon/router'

// Read from the environment, as an app reads ids from a database: this one is
// nowhere in the code.
const missing = () => process.env.PYREON_TEST_NOT_FOUND_ID

export const getStaticPaths = () => ['one', missing()].filter((id) => id !== undefined).map((id) => ({ params: { id } }))

export const guard = ({ params }: { params: { id: string } }) => {
  if (params.id === missing()) notFound()
}

export default function Item() {
  return h('main', null, 'ITEM_PAGE')
}
