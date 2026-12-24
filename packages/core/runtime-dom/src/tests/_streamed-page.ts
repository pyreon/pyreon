import type { VNode } from '@pyreon/core'
import { renderToStream } from '@pyreon/runtime-server'
import { loadStreamed } from '@pyreon/test-utils/load-streamed'

/** The HTML of a streamed page once its own swap scripts ran. */
export async function streamedPage(root: VNode): Promise<string> {
  let html = ''
  const reader = renderToStream(root).pipeThrough(new TextDecoderStream()).getReader()
  for (let part = await reader.read(); !part.done; part = await reader.read()) html += part.value
  const page = loadStreamed(html)
  for (const script of page.querySelectorAll('script')) script.remove()
  page.remove()

  return page.innerHTML
}
