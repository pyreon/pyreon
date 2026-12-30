/** A visitor types before the page is hydrated (#5583): the field shows it, and the app gets it. No compiler sees an app in Solid mode. */
import { hydrateRoot as startOfZero } from '@pyreon/runtime-dom'
import { expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { createSignal, hydrate } from './index'
import { jsx } from './jsx-runtime'

// The first one runs before anything of the layer has started an app.
it.each([
  ['a Zero app or an island', startOfZero],
  ['hydrate()', (el: Element, app: ReturnType<typeof jsx>) => hydrate(() => app, el)],
] as const)('what a visitor typed before %s starts stays, and the app has it', async (_name, start) => {
  const el = document.body.appendChild(document.createElement('div'))
  el.innerHTML = '<!--$--><div><input value="a" /><p>a</p></div><!--/$-->'
  await userEvent.click(el.querySelector('input')!)
  await userEvent.keyboard('b')
  function Name() {
    const [name, setName] = createSignal('a')

    return jsx('div', {
      children: [
        jsx('input', { value: () => name(), onInput: (e: Event) => setName((e.target as HTMLInputElement).value) }),
        jsx('p', { children: () => name() }),
      ],
    })
  }
  const end = start(el, jsx(Name, {}))
  await expect.poll(() => el.querySelector('p')!.textContent).toBe('ab')
  // Not the field of the server: this layer makes the elements of a component again when its state changes.
  expect(el.querySelector('input')!.value).toBe('ab')
  end()
  el.remove()
})
