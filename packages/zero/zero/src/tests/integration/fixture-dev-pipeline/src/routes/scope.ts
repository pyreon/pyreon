import { h } from '@pyreon/core'
import { _requestOwner } from '@pyreon/reactivity/internal'
import { useRequestLocals } from '@pyreon/server'

// Renders whether the entry middleware ran in THIS request's scope (#5012).
export default function Scope() {
  const owner = _requestOwner()
  const same = owner !== null && useRequestLocals().mwOwner === owner

  return h('p', { id: 'scope' }, same ? 'scope:same' : 'scope:different')
}
