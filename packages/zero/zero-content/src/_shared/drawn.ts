import type { VNodeChild } from '@pyreon/core'
import { onMount } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'

/** The text between the tags. It arrives as a function when it reads a signal. Anything but a text is a mistake and gives none. */
export function textOf(children: VNodeChild): string {
  const text = typeof children === 'function' ? children() : children

  return typeof text === 'string' ? text : ''
}

/**
 * The markup that `draw` makes in the browser: `undefined` on the server, until the first one is ready, and when `draw` has none.
 * `draw` runs again when a signal changes that it read before its first `await`. What arrives late, for an older text or after
 * the component is gone, is dropped; `isLate` lets `draw` save the work.
 */
export function useDrawn(draw: (isLate: () => boolean) => Promise<string | undefined>): () => string | undefined {
  const drawn = signal<string | undefined>(undefined)

  onMount(() => {
    let turn = 0
    const drawing = effect(() => {
      const mine = ++turn
      const isLate = (): boolean => mine !== turn

      void draw(isLate).then((markup) => {
        if (!isLate()) drawn.set(markup)
      })
    })

    return () => {
      turn++
      drawing.dispose()
    }
  })

  return drawn
}
