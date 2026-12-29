/** In an app that comes from React, a body runs again with every state: what was typed in the search is still there. */
import { useState } from '@pyreon/react-compat'
import { jsx } from '@pyreon/react-compat/jsx-runtime'
import { type HookTableLayer, hookRow, runHookRow } from '@pyreon/test-utils/compat'
import { useSearch } from '../search/search-runtime'

const layer = { useState, jsx } as unknown as HookTableLayer

it('keeps an open search with its query, and asks for the index once', () =>
  runHookRow(
    layer,
    hookRow('useSearch', {
      use: (_, log) =>
        useSearch({ debounceMs: 1, fetch: (() => (log.push('asks for the index'), new Promise(() => {}))) as unknown as typeof fetch }),
      read: (search) => [search.open(), search.query(), search.status()],
      act: async (search) => {
        search.toggle()
        search.query.set('signal')
        await new Promise((resolve) => setTimeout(resolve, 15))
      },
      later: () => {},
      shown: [true, 'signal', 'searching'],
      log: ['asks for the index'],
    })[1],
  ))
