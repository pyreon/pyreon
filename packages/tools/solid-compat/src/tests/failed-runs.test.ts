/** Bodies that throw: see `@pyreon/test-utils/compat`. */
import { failedFirstRunCases, failedRunCases, type RebuildingLayer } from '@pyreon/test-utils/compat'
import { createMemo, createSignal, onMount } from '../index'
import { jsx } from '../jsx-runtime'

const layer: RebuildingLayer = {
  jsx: jsx as RebuildingLayer['jsx'],
  useNumber: () => {
    const [n, setN] = createSignal(0)

    return [n(), setN]
  },
  onceMounted: onMount,
  watch: (read) => void createMemo(read),
}

failedRunCases(layer)
failedFirstRunCases(layer)
