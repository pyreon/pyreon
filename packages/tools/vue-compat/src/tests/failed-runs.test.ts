/** Bodies that throw: see `@pyreon/test-utils/compat`. */
import { failedFirstRunCases, failedRunCases, type RebuildingLayer } from '@pyreon/test-utils/compat'
import { onBeforeUpdate, onMounted, onUpdated, ref, watchEffect } from '../index'
import { jsx } from '../jsx-runtime'

const layer: RebuildingLayer = {
  jsx: jsx as RebuildingLayer['jsx'],
  useNumber: () => {
    const n = ref(0)

    return [n.value, (value) => (n.value = value)]
  },
  onceMounted: onMounted,
  onUpdates: (fn) => {
    onBeforeUpdate(fn)
    onUpdated(fn)
  },
  watch: (read) => watchEffect(() => void read()),
}

failedRunCases(layer)
failedFirstRunCases(layer)
