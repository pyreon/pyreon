// @vitest-environment node
/**
 * Pins what `renderToStream` writes for pages with late `<Suspense>` boundaries in `fixtures/stream-swap.json`, which the real-Chromium test
 * (`hydrate-stream-swap.browser.test.ts`) parses. A stale fixture fails this
 * test; regenerate it with `vitest -u` (a file snapshot).
 */
import type { VNodeChild } from '@pyreon/core'
import { renderToStream } from '@pyreon/runtime-server'
import { expect, it } from 'vitest'
import { streamSwapList, streamSwapPage } from './_stream-swap-page'

async function written(page: VNodeChild): Promise<string> {
  let stream = ''
  const reader = renderToStream(page as never).pipeThrough(new TextDecoderStream()).getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return stream
    stream += value
  }
}

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 1))

/** The page whose boundary arrives while the second cell of the list is waited for. */
async function writtenList(): Promise<string> {
  const flush = globalThis as { __PYREON_STYLER_FLUSH__?: () => readonly [variables: string, rules: string] }
  let rules = ''
  flush.__PYREON_STYLER_FLUSH__ = () => {
    const all = rules
    rules = ''

    return ['', all]
  }
  let cellWaits = (): void => {}
  let dataDone = (): void => {}
  const atCell = new Promise<void>((resolve) => (cellWaits = resolve))
  const data = new Promise<void>((resolve) => (dataDone = resolve))
  try {
    return await written(
      streamSwapList(async (name) => {
        if (name === 'data') {
          await atCell
          await tick()
          rules = 'b { color: red }'
          dataDone()
        } else if (name === 'cell 1') {
          cellWaits()
          await data
          await tick()
        }
      }),
    )
  } finally {
    delete flush.__PYREON_STYLER_FLUSH__
  }
}

it('the pinned stream is what the renderer writes now', async () => {
  // The second field waits for the first, so the order of the swaps is fixed.
  let firstDone = (): void => {}
  const first = new Promise<void>((resolve) => (firstDone = resolve))
  const wait = async (name: string): Promise<void> => {
    if (name === 'second') await first
    await tick()
    if (name === 'first') firstDone()
  }

  const stream = await written(streamSwapPage(wait))
  // Both fields came late: their fallbacks went out, then one swap each.
  expect(stream).toContain('<i>loading first</i>')
  expect(stream).toContain('<i>loading second</i>')
  expect(stream.match(/<script>__NS\("/g)).toHaveLength(2)

  const list = await writtenList()
  // The boundary and its style arrive in the second row, before its cell.
  expect(list).toMatch(/<span>row 0<\/span>.*<style.*<template.*<span>row 1<\/span>/)
  await expect(`${JSON.stringify({ stream, list }, null, 2)}\n`).toMatchFileSnapshot('./fixtures/stream-swap.json')
})
