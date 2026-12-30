/** A visitor types before the page is hydrated (#5583): the field shows it, and the app gets it. No compiler sees an app in Svelte mode. */
import { hydrateRoot } from '@pyreon/runtime-dom'
import { expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { writable } from './index'
import { jsx } from './jsx-runtime'

it('what a visitor typed before a Zero app or an island starts stays, and the app has it', async () => {
  const el = document.body.appendChild(document.createElement('div'))
  el.innerHTML = '<!--$--><div><input value="a" /><p>a</p></div><!--/$-->'
  await userEvent.click(el.querySelector('input')!)
  await userEvent.keyboard('b')
  const name = writable('a')
  function Name() {
    let shown = ''
    name.subscribe((value) => (shown = value))

    return jsx('div', {
      children: [
        jsx('input', { value: shown, onInput: (e: Event) => name.set((e.target as HTMLInputElement).value) }),
        jsx('p', { children: shown }),
      ],
    })
  }
  const end = hydrateRoot(el, jsx(Name, {}))
  await expect.poll(() => el.querySelector('p')!.textContent).toBe('ab')
  // Not the field of the server: this layer makes the elements of a component again when its state changes.
  expect(el.querySelector('input')!.value).toBe('ab')
  end()
  el.remove()
})
