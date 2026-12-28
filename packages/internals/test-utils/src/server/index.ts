/** Helpers for tests of what runs during a server render. */
import { type ComponentFn, h, nativeCompat, type Props, Suspense, type VNode } from '@pyreon/core'
import { renderToStream, renderToString } from '@pyreon/runtime-server'

export { runInNode } from './run-in-node'

/** Long enough for work that was put into a microtask to run. */
export const later = (ms = 5): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** The whole text of a stream. */
export const readAll = (stream: ReadableStream<Uint8Array<ArrayBuffer>>): Promise<string> => new Response(stream).text()

/** Both server renderers, for `describe.each`; `jsx` is the factory of the layer under test. */
export const serverRenderers = (
  jsx: (type: ComponentFn, props: Props) => VNode,
): [name: string, render: (component: unknown) => Promise<string>][] => [
  ['renderToString', (component) => renderToString(jsx(component as ComponentFn, {}))],
  ['renderToStream', (component) => readAll(renderToStream(jsx(component as ComponentFn, {})))],
]

/** `content` below a `<Suspense>`, rendered 15 ms after the rest of the page. */
const late = (content: () => VNode): VNode => {
  const Late = nativeCompat(async () => {
    await later(15)

    return content()
  })

  return h(Suspense, { fallback: 'wait' }, h(Late as unknown as ComponentFn, null))
}

/**
 * How a request with late content ends, for `it.each`: with the content, or
 * before it, and then the content renders after its request. Each resolves when
 * the content has rendered.
 */
export const lateRequests: [name: string, run: (content: () => VNode) => Promise<void>][] = [
  [
    'a stream that is read to its end',
    async (content) => {
      await readAll(renderToStream(late(content)))
    },
  ],
  [
    'a reader that leaves early',
    async (content) => {
      const reader = renderToStream(late(content)).getReader()
      await reader.read()
      await reader.cancel()
      await later(30)
    },
  ],
  [
    'a boundary that times out',
    async (content) => {
      await readAll(renderToStream(late(content), { suspenseTimeoutMs: 5 }))
      await later(30)
    },
  ],
]
