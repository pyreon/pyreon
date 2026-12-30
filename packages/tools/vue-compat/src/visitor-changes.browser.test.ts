/** A visitor types before the page is hydrated (#5583): the field shows it, and the app gets it. No compiler sees an app in Vue mode. */
import { hydrateRoot } from '@pyreon/runtime-dom'
import { expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { ref } from './index'
import { jsx } from './jsx-runtime'

it('what a visitor typed before a Zero app or an island starts stays, and the app has it', async () => {
  const el = document.body.appendChild(document.createElement('div'))
  el.innerHTML = '<!--$--><div><input value="a" /><p>a</p></div><!--/$-->'
  await userEvent.click(el.querySelector('input')!)
  await userEvent.keyboard('b')
  function Name() {
    const name = ref('a')

    return jsx('div', {
      children: [
        jsx('input', { value: name.value, onInput: (e: Event) => (name.value = (e.target as HTMLInputElement).value) }),
        jsx('p', { children: name.value }),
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
