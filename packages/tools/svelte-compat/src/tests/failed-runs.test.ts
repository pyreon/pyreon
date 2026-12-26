/** Bodies that throw: see `@pyreon/test-utils/compat`. */
import { failedFirstRunCases, failedRunCases, type RebuildingLayer } from '@pyreon/test-utils/compat'
import { get, onMount, writable } from '../index'
import { jsx } from '../jsx-runtime'

const count = writable(0)

const layer: RebuildingLayer = {
  jsx: jsx as RebuildingLayer['jsx'],
  useNumber: () => {
    count.subscribe(() => {})

    return [get(count), count.set]
  },
  onceMounted: onMount,
}

beforeEach(() => {
  count.set(0)
})

failedRunCases(layer)
failedFirstRunCases(layer)
