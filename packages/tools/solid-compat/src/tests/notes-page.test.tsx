import { renderToString } from '@pyreon/runtime-server'
import { Name, NAME_SERVED } from './fixtures/name'
import { NotesPage, SERVED } from './fixtures/notes'

it('the pages that the tests in Chromium take over are what a server sends', async () => {
  expect(await renderToString(<NotesPage />)).toBe(SERVED)
  expect(await renderToString(<Name />)).toBe(NAME_SERVED)
})
