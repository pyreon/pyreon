// @vitest-environment node
import { h } from '@pyreon/core'
import { renderToString } from '@pyreon/runtime-server'
import { expect, it } from 'vitest'
import { Playground } from '../components/Playground'

it('a page of the server has the texts of <Playground>, and its preview is loaded once, in the browser', async () => {
  const page = await renderToString(h(Playground, { html: '<i>one</i>', js: 'run()' }))
  expect(page).toContain('run()')
  expect(page).toContain('<iframe')
  expect(page).not.toContain('srcdoc')
})
