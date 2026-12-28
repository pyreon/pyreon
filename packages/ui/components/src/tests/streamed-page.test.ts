// @vitest-environment node
/**
 * Pins what the server sends for `streamed-page.fixture.ts`, which the
 * real-Chromium test (`streamed-page.browser.test.ts`) opens: `createHandler`
 * does not run in a page. A stale fixture fails this test; regenerate it with
 * `vitest -u` (a file snapshot).
 */
import type { ComponentFn } from '@pyreon/core'
import { createHandler } from '@pyreon/server'
import { expect, it } from 'vitest'
import { APP_CSS, App, LateApp, LateThemeApp, routes, startParts, TEMPLATE } from './streamed-page.fixture'

const send = async (mode: 'string' | 'stream', app: ComponentFn = App, path = '/'): Promise<string[]> => {
  const handler = createHandler({
    App: app,
    routes,
    mode,
    template: TEMPLATE,
    clientEntry: false,
    middleware: [(ctx) => void (ctx.locals.cspNonce = 'n0nce')],
  })

  const parts: string[] = []
  const reader = (await handler(new Request(`http://localhost${path}`))).body!.pipeThrough(new TextDecoderStream()).getReader()
  for (let part = await reader.read(); !part.done; part = await reader.read()) parts.push(part.value)

  return parts
}

const sendPage = async (mode: 'string' | 'stream', app?: ComponentFn): Promise<string> => (await send(mode, app)).join('')

const sendParts = (mode: 'string' | 'stream'): Promise<string[]> => {
  startParts(mode)

  return send(mode, App, '/parts')
}

it('the pinned pages are what the server sends now', async () => {
  const pages = {
    string: await sendPage('string'),
    stream: await sendPage('stream'),
    'early head': await sendPage('stream', LateApp),
    'late theme': await sendPage('stream', LateThemeApp),
    'late theme as one string': await sendPage('string', LateThemeApp),
    parts: await sendParts('stream'),
    'parts as one string': await sendParts('string'),
  }
  const { stream } = pages
  const [head, early] = [stream, pages['early head']].map((page) => page.slice(0, page.indexOf('</head>'))) as [string, string]

  // The styles of the shell, then the styler's tag, then the app's stylesheet.
  const places = ['data-pyreon-vars', '<style data-pyreon-stream="shell"', '<style data-pyreon-styler', APP_CSS].map((tag) => head.indexOf(tag))
  expect(places).toEqual([...places].sort((a, b) => a - b))
  expect(places[0]).toBeGreaterThan(0)
  // This one has the place for the styles, and the styles behind it.
  expect(early).toContain(`<style data-pyreon-styler nonce="n0nce"></style>${APP_CSS}`)
  expect(early).not.toContain('data-pyreon-stream')
  // Both boundaries came late, each with styles of its own.
  for (const [id, padding] of [['0', '5px'], ['1', '6px']]) {
    expect(stream.slice(stream.indexOf(`<style data-pyreon-stream="${id}"`), stream.indexOf(`<template id="pyreon-t-${id}"`))).toContain(`padding: ${padding}`)
  }
  // The boundary is there before the row that was held back, and the row is behind its own failure.
  const parts = pages.parts.join('')
  const order = ['id="base"', 'id="between"', 'id="meanwhile"', 'id="failed"', 'id="row"', 'id="behind"'].map((id) => parts.indexOf(id))
  expect(order).toEqual([...order].sort((a, b) => a - b))
  expect(order[0]).toBeGreaterThan(0)
  await expect(`${JSON.stringify(pages, null, 2)}\n`).toMatchFileSnapshot('./fixtures/streamed-page.json')
})
