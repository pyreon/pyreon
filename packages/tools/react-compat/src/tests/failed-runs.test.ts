/** Bodies that throw: see `@pyreon/test-utils/compat`. */
import { registerErrorHandler } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { failedRunCases, type FailingLayer } from '@pyreon/test-utils/compat'
import { expect, it } from 'vitest'
import { memo, useState } from '../index'
import { jsx } from '../jsx-runtime'

const layer: FailingLayer = {
  jsx: jsx as FailingLayer['jsx'],
  useNumber: () => useState(0),
}

failedRunCases(layer)

it('names a memo() by its component, or by its displayName', () => {
  const names: string[] = []
  const off = registerErrorHandler((report) => names.push(report.component))
  const Row = memo(function Row(): never {
    throw new Error('boom')
  })
  const Named = memo((): never => {
    throw new Error('boom')
  })
  Named.displayName = 'Table.Cell'
  for (const type of [Row, Named]) mount(jsx(type, {}), document.createElement('div'))()
  off()
  expect(names).toEqual(['Row', 'Table.Cell'])
})
