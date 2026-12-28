/** A visitor types before the page is hydrated (#5583): `hydrate()` keeps it, and the app gets it. No compiler sees an app in Solid mode. */
import { expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { createSignal, hydrate } from './index'
import { jsx } from './jsx-runtime'

it('what a visitor typed before hydrate() stays, and the app has it', async () => {
  const el = document.body.appendChild(document.createElement('div'))
  el.innerHTML = '<div><input value="a"><p>a</p></div>'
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
  const end = hydrate(() => jsx(Name, {}), el)
  await expect.poll(() => el.querySelector('p')!.textContent).toBe('ab')
  expect(el.querySelector('input')!.value).toBe('ab')
  end()
  el.remove()
})
