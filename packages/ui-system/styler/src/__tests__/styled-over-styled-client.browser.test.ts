import { mountInBrowser } from '@pyreon/test-utils/browser'
import { expect, it } from 'vitest'
import { COLOURS, colours, loadLater, page } from './styled-over-styled.fixture'

it('the same rule wins on a page that only the client renders', () => {
  loadLater()
  const { container, unmount } = mountInBrowser(page())
  expect(colours(container)).toEqual(COLOURS)
  unmount()
})
