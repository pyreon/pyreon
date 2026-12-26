/**
 * `row-end.test.tsx` in Chromium, where a connected row moves with
 * `moveBefore`: the same pages through the real transform and through `h()`.
 */
import { afterEach, beforeEach, describe, it, vi } from 'vitest'
import { everyChange, everyOrder, H_PAGES, limitMoves, ROW_KINDS } from './_row-end-cases'
import * as compiled from './fixtures/row-end.fixture'

beforeEach(limitMoves)

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe.each([
  ['h()', H_PAGES],
  ['the compiler', compiled],
])('rows that have content later, built by %s', (_by, pages) => {
  it.each(ROW_KINDS)('every order: %s (%s)', (kind) => everyOrder(pages, kind))

  it.each(ROW_KINDS)('every change: %s (%s)', (kind) => everyChange(pages, kind))
})
