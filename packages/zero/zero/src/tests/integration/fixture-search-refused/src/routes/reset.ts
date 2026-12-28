import { h } from '@pyreon/core'
import { defineSearch } from '@pyreon/router'

/** A key without a default: the page is nothing without it. */
export const search = defineSearch({
  '~standard': {
    version: 1,
    vendor: 'fixture',
    validate: (value: unknown) => {
      const { token } = value as { token?: string }

      return token === undefined ? { issues: [{ message: 'required', path: ['token'] }] } : { value: { token } }
    },
  },
})

export default function Reset() {
  return h('h1', null, 'Choose a password')
}
