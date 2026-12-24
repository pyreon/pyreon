import type { VNode } from '@pyreon/core'
import { renderToStream } from '@pyreon/runtime-server'

/** The HTML of a streamed page once its swap scripts ran. */
export async function streamedPage(root: VNode): Promise<string> {
  const page = document.createElement('div')
  let html = ''
  const reader = renderToStream(root).getReader()
  for (let part = await reader.read(); !part.done; part = await reader.read()) html += part.value
  page.innerHTML = html
  for (const [, slot, content] of html.matchAll(/__NS\("(.+?)","(.+?)"\)/g)) {
    const template = page.querySelector<HTMLTemplateElement>(`#${content}`)!
    page.querySelector(`#${slot}`)!.replaceWith(template.content.cloneNode(true))
    template.remove()
  }
  for (const script of page.querySelectorAll('script')) script.remove()

  return page.innerHTML
}
