import { signal } from '@pyreon/reactivity'
import { h } from '@pyreon/core'

/**
 * The same as JSX, written with `h()`. Press the button: a function as a child or as `class`
 * is read again when its signal changes, and only that place on the page is updated.
 */
export default function HReactiveChildrenReactiveClass() {
  const active = signal(true)

  return h('div', { class: 'col' },
  h('div', { class: 'row' },
    h('button', { onClick: () => active.update(v => !v) },
      () => active() ? 'Turn off' : 'Turn on',
    ),
    h('span', {
      class: () => active() ? 'badge' : 'muted',
      style: { padding: '4px 10px' },
    }, () => active() ? 'ON' : 'OFF'),
  ),
  h('div', { class: 'muted' }, 'Only the label and its class change. Nothing else is built again.'),
  )
}
