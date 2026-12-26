/**
 * @vitest-environment happy-dom
 *
 * The callbacks of `<Script>` and of a `createScript()` component follow a value that changes
 * after mount, and a script that still waits is loaded as its props are then
 * (`@pyreon/test-utils/follows`).
 */
import { h } from '@pyreon/core'
import type { VNodeChild } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import type { Samples } from '@pyreon/test-utils/follows'
import { follows, summary } from '@pyreon/test-utils/follows'
import { expect, it } from 'vitest'
import type { ScriptProps } from '../script'
import { createScript, Script } from '../script'

const asked: string[] = []
const later = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5))

/** Scripts are written to `<head>`, which starts empty, and nothing is fetched. */
const around = (content: VNodeChild): VNodeChild => {
  asked.length = 0
  document.head.replaceChildren()
  return content
}

const check = async <Props>(
  component: unknown,
  samples: Partial<Samples<Props>>,
  props: Record<string, unknown> = {},
): Promise<string[]> => summary(await follows<Props>(component, samples, { around, props }))

const said = { onLoad: 'load', onError: 'error' } as const

const loads = (event: 'load' | 'error') => async (): Promise<string> => {
  asked.length = 0
  document.head.querySelector('script')?.dispatchEvent(new Event(event))
  await later()

  return asked.join()
}

const heard = (name: keyof typeof said) => ({
  values: [() => asked.push('first handler'), () => asked.push('second handler')] as const,
  probe: loads(said[name]),
})

const once = 'read when the script is loaded: a script that has run cannot be taken back'

const scripts: Samples<ScriptProps> = {
  src: once,
  strategy: 'read when the component is mounted',
  children: once,
  id: once,
  async: once,
  onLoad: heard('onLoad'),
  onError: heard('onError'),
}

const Loading = createScript((props) =>
  h(
    'p',
    null,
    () => (props.pending() ? 'waits' : 'asked'),
    () => (props.needsSentinel ? h('i', { ref: props.sentinelRef }) : null),
  ),
)

it('<Script> follows every prop', async () => {
  expect(await check<ScriptProps>(Script, scripts, { src: '/one.js' })).toEqual([])
})

it('a createScript() component follows every prop', async () => {
  expect(await check<ScriptProps>(Loading, scripts, { src: '/one.js' })).toEqual([])
})

/** A script that waits for a click is loaded as the props are then. */
it('<Script> that still waits follows every prop', async () => {
  const load = async (): Promise<void> => {
    document.dispatchEvent(new Event('click'))
    await later()
  }
  const props = { strategy: 'onInteraction', src: '/one.js' }
  const samples = {
    src: { values: ['/one.js', '/two.js'], probe: load },
    children: { values: ['/* one */', '/* two */'], with: { src: undefined }, probe: load },
    id: { values: ['one', 'two'], probe: load },
    async: { values: [true, false], probe: load },
  } as const
  expect(await check<ScriptProps>(Script, samples, props)).toEqual([])
  const refused = { src: { values: ['/one.js', 'javascript:alert(1)'], probe: load } } as const
  expect(await check<ScriptProps>(Script, refused, props)).toEqual([])
})

it('<Script>{code()}</Script> runs the code, not the text of a function', async () => {
  const root = document.createElement('div')
  mount(around(h(Script, null, () => '/* code */')), root)
  await later()
  expect(document.head.querySelector('script')!.textContent).toBe('/* code */')
})
