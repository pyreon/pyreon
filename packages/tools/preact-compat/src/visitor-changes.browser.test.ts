/** A visitor types before the page is hydrated (#5583): `hydrate()` keeps it, and the app gets it. No compiler sees an app in Preact mode. */
import { expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { useState } from './hooks'
import { hydrate, render } from './index'
import { jsx } from './jsx-runtime'

it('what a visitor typed before hydrate() stays, and the app has it', async () => {
  const el = document.body.appendChild(document.createElement('div'))
  el.innerHTML = '<div><input value="a"><p>a</p></div>'
  const field = el.querySelector('input')!
  await userEvent.click(field)
  await userEvent.keyboard('b')
  function Name() {
    const [name, setName] = useState('a')

    return jsx('div', {
      children: [
        jsx('input', { value: name, onInput: (e: Event) => setName((e.target as HTMLInputElement).value) }),
        jsx('p', { children: name }),
      ],
    })
  }
  hydrate(jsx(Name, {}), el)
  await expect.poll(() => el.querySelector('p')!.textContent).toBe('ab')
  expect([el.querySelector('input') === field, field.value]).toEqual([true, 'ab'])
  render(null, el)
  el.remove()
})
