/** A visitor types before the page is hydrated (#5583): the field shows it, and the app gets it. No compiler sees an app in Solid mode. */
import { hydrateRoot as startOfZero } from '@pyreon/runtime-dom'
import { expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { hydrate } from './index'
import { jsx } from './jsx-runtime'
import { Name, NAME_SERVED } from './tests/fixtures/name'

// The first one runs before anything of the layer has started an app.
it.each([
  ['a Zero app or an island', startOfZero],
  ['hydrate()', (el: Element, app: ReturnType<typeof jsx>) => hydrate(() => app, el)],
] as const)('what a visitor typed before %s starts stays, and the app has it', async (_name, start) => {
  const el = document.body.appendChild(document.createElement('div'))
  el.innerHTML = NAME_SERVED
  const field = el.querySelector('input')!
  await userEvent.click(field)
  await userEvent.keyboard('b')
  const end = start(el, jsx(Name, {}))
  await expect.poll(() => el.querySelector('p')!.textContent).toBe('ab')
  expect([el.querySelector('input') === field, field.value, document.activeElement === field]).toEqual([true, 'ab', true])
  end()
  el.remove()
})
