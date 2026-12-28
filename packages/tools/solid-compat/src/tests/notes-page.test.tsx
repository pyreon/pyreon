import { renderToString } from '@pyreon/runtime-server'
import { NotesPage, SERVED } from './fixtures/notes'

it('the page that the test in Chromium takes over is what a server sends', async () => {
  expect(await renderToString(<NotesPage />)).toBe(SERVED)
})
