/** Bodies that throw: see `@pyreon/test-utils/compat`. */
import { failedRunCases, type FailingLayer } from '@pyreon/test-utils/compat'
import { useState } from '../hooks'
import { jsx } from '../jsx-runtime'

const layer: FailingLayer = {
  jsx: jsx as FailingLayer['jsx'],
  useNumber: () => useState(0),
}

failedRunCases(layer)
