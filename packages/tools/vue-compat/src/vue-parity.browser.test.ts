/** The pages of `tests/fixtures` in Chromium: on Vue itself and on this layer, compared after each step. */
import { describe, it } from 'vitest'
import { contentPages } from './tests/fixtures/content-pages'
import { instancePages } from './tests/fixtures/instance-pages'
import { compare } from './tests/fixtures/two-sides'

describe('a page on Vue and here, in Chromium', () => {
  it.each(instancePages)('%s', (_name, open, differences) => compare(open, differences))
  it.each(contentPages)('content of a Pyreon component: %s', (_name, open) => compare(open))
})
