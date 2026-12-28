/** A visitor types before the page is hydrated (#5583): `hydrateRoot()` keeps it, and the app gets it. No compiler sees an app in React mode. */
import { expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { hydrateRoot } from './dom'
import { useState } from './index'
import { jsx } from './jsx-runtime'

it('what a visitor typed before hydrateRoot() stays, and the app has it', async () => {
  const el = document.body.appendChild(document.createElement('div'))
  el.innerHTML = '<div><input value="a"><p>a</p></div>'
  const field = el.querySelector('input')!
  await userEvent.click(field)
  await userEvent.keyboard('b')
  function Name() {
    const [name, setName] = useState('a')

    return jsx('div', {
      children: [
        jsx('input', { value: name, onChange: (e: Event) => setName((e.target as HTMLInputElement).value) }),
        jsx('p', { children: name }),
      ],
    })
  }
  const root = hydrateRoot(el, jsx(Name, {}))
  await expect.poll(() => el.querySelector('p')!.textContent).toBe('ab')
  expect([el.querySelector('input') === field, field.value]).toEqual([true, 'ab'])
  root.unmount()
  el.remove()
})
