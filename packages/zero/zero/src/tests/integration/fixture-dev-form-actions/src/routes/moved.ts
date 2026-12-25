import { h } from '@pyreon/core'
import { redirect } from '@pyreon/router'
import { defineAction, fail } from '@pyreon/zero/actions'

// The page renders again after the action, and its loader redirects then.
export const action = defineAction(async () => fail(422, { error: 'name required' }))

export const loader = async () => redirect('/guest')

export default function Moved() {
  return h('p', null, 'moved')
}
