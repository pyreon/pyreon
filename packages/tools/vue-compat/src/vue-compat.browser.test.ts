import { type ComponentFn, h } from '@pyreon/core'
import { describe, expect, it } from 'vitest'
import { userEvent } from 'vitest/browser'
import { mountInBrowser } from '@pyreon/test-utils/browser'
import { createApp, defineAsyncComponent, defineComponent, isRef, KeepAlive, nextTick, reactive, ref, Teleport, Transition, unref } from './index'
import { jsx } from './jsx-runtime'

/**
 * Real-browser smoke test for `@pyreon/vue-compat`.
 *
 * Per the test-environment-parity rule (`pyreon/require-browser-smoke-test`),
 * every browser-categorized package must ship at least one
 * `*.browser.test.*` file. This catches regressions that happy-dom unit
 * tests can hide: importing the public API and exercising the Vue 3
 * Composition API shim (`ref`, `unref`) end-to-end in real Chromium.
 */
describe('@pyreon/vue-compat — browser smoke', () => {
  it('creates a ref and reads its value through unref()', () => {
    const r = ref('vue-compat')
    expect(isRef(r)).toBe(true)
    expect(unref(r)).toBe('vue-compat')
  })

  it('mounts a static element in real browser', () => {
    const r = ref('hello, vue')
    const vnode = h('div', { id: 'vue-compat' }, unref(r))
    const { container, unmount } = mountInBrowser(vnode)
    const el = container.querySelector('#vue-compat')!
    expect(el.textContent).toBe('hello, vue')
    unmount()
    expect(document.getElementById('vue-compat')).toBeNull()
  })
})

describe('@pyreon/vue-compat — defineAsyncComponent options in real Chromium', () => {
  const tick = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms))

  it('shows loadingComponent after `delay`, then swaps in the loaded component', async () => {
    let resolve!: (m: { default: ComponentFn }) => void
    const A = defineAsyncComponent({
      loader: () => new Promise<{ default: ComponentFn }>((r) => (resolve = r)),
      loadingComponent: () => h('i', { id: 'async-loading' }, 'loading'),
      delay: 20,
    })
    const { container, unmount } = mountInBrowser(h(A, {}))
    expect(container.querySelector('#async-loading')).toBeNull()
    await tick(60)
    expect(container.querySelector('#async-loading')).not.toBeNull()
    resolve({ default: () => h('b', { id: 'async-loaded' }, 'ready') })
    await tick()
    expect(container.querySelector('#async-loading')).toBeNull()
    expect(container.querySelector('#async-loaded')?.textContent).toBe('ready')
    unmount()
  })

  it('renders errorComponent with the timeout error', async () => {
    const A = defineAsyncComponent({
      loader: () => new Promise<ComponentFn>(() => {}),
      errorComponent: (p: { error: Error }) => h('u', { id: 'async-error' }, p.error.message),
      timeout: 20,
    })
    const { container, unmount } = mountInBrowser(h(A, {}))
    await tick(60)
    expect(container.querySelector('#async-error')?.textContent).toBe('Async component timed out after 20ms.')
    unmount()
  })
})

describe('@pyreon/vue-compat — createApp root in real Chromium', () => {
  it('a stateful root mounted with createApp re-renders on a real click', async () => {
    const Counter = () => {
      const count = ref(0)
      return jsx('button', { onClick: () => count.value++, children: `count ${count.value}` })
    }
    const el = document.body.appendChild(document.createElement('div'))
    const unmount = createApp(Counter as ComponentFn).mount(el)
    el.querySelector('button')!.click()
    await new Promise((r) => setTimeout(r, 0))
    expect(el.textContent).toBe('count 1')
    unmount()
    el.remove()
  })
})

describe('@pyreon/vue-compat — typing into a form with real keys', () => {
  interface Form {
    name: string
  }

  /** Types "hello" into a field of what `makeForm` gives, sends the form, and says what was sent and what has the focus. */
  async function typeAndSend(makeForm: () => Form): Promise<[sent: string, focus: string]> {
    let sent = ''
    const Page = defineComponent({
      setup() {
        const form = makeForm()

        return () =>
          jsx('form', {
            onSubmit: (event: Event) => {
              event.preventDefault()
              sent = form.name
            },
            children: [
              jsx('input', { value: form.name, onInput: (event: Event) => (form.name = (event.target as HTMLInputElement).value) }),
              jsx('button', { children: 'Send' }),
            ],
          })
      },
    })
    const el = document.body.appendChild(document.createElement('div'))
    const unmount = createApp(Page).mount(el)
    await userEvent.click(el.querySelector('input')!)
    await userEvent.keyboard('hello')
    const focus = document.activeElement!.tagName
    await userEvent.click(el.querySelector('button')!)
    unmount()
    el.remove()

    return [sent, focus]
  }

  it.each<[string, () => Form]>([
    ['an object in a ref', () => ref({ name: '' }).value],
    ['a string in a ref', () => {
      const name = ref('')

      return {
        get name() {
          return name.value
        },
        set name(value) {
          name.value = value
        },
      }
    }],
    ['a reactive() object of the component', () => reactive({ name: '' })],
  ])('%s: the whole word arrives, in the field that had the focus', async (_what, makeForm) => {
    expect(await typeAndSend(makeForm)).toEqual(['hello', 'INPUT'])
  })
})

describe('@pyreon/vue-compat — what only a browser shows', () => {
  const frame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)))

  function open(setup: () => () => unknown): [page: HTMLElement, close: () => void] {
    const page = document.body.appendChild(document.createElement('div'))
    const app = createApp(defineComponent({ setup: setup as never }))
    app.mount(page)

    return [page, () => {
      app.unmount()
      page.remove()
    }]
  }

  it('the cursor stays in the middle of a word while the page around the field renders', async () => {
    const word = ref('held')
    const [page, close] = open(() => () =>
      jsx('div', {
        title: word.value,
        children: [
          jsx('p', { children: word.value.length }),
          jsx('input', { value: word.value, onInput: (event: Event) => (word.value = (event.target as HTMLInputElement).value) }),
        ],
      }),
    )
    const input = page.querySelector('input')!
    input.focus()
    input.setSelectionRange(2, 2)
    await userEvent.keyboard('ab')
    await frame()
    expect([word.value, input.selectionStart, document.activeElement === input, page.querySelector('p')!.textContent]).toEqual(['heabld', 4, true, '6'])
    close()
  })

  it('<KeepAlive> keeps the field and the state of what it hides, also when its parent renders', async () => {
    const [shown, n] = [ref(true), ref(0)]
    const [page, close] = open(() => () =>
      jsx('div', { children: [n.value, jsx(KeepAlive, { active: () => shown.value, children: jsx('input', { title: String(n.value) }) })] }),
    )
    const input = page.querySelector('input')!
    await userEvent.type(input, 'text')
    shown.value = false
    await frame()
    expect(input.checkVisibility()).toBe(false)
    n.value++
    shown.value = true
    await frame()
    expect([page.querySelector('input') === input, input.value, input.title, input.checkVisibility()]).toEqual([true, 'text', '1', true])
    close()
  })

  it('<Teleport> updates its content in place, and takes it away with the app', async () => {
    const target = document.body.appendChild(document.createElement('aside'))
    const n = ref(0)
    const [, close] = open(() => () => jsx(Teleport, { to: target, children: [jsx('input', {}), jsx('b', { children: n.value })] }))
    const input = target.querySelector('input')!
    await userEvent.type(input, 'text')
    n.value++
    await frame()
    expect([target.querySelector('input') === input, input.value, target.textContent, document.activeElement === input]).toEqual([true, 'text', '1', true])
    close()
    expect(target.childNodes).toHaveLength(0)
    target.remove()
  })

  it('<Transition> gives its classes to the element that comes and goes', async () => {
    const shown = ref(false)
    const [page, close] = open(() => () => jsx(Transition, { name: 'fade', show: () => shown.value, children: jsx('p', { style: 'transition: opacity 50ms' }) }))
    expect(page.querySelector('p')).toBeNull()
    shown.value = true
    await nextTick()
    expect(page.querySelector('p')!.className).toContain('fade-enter')
    close()
  })
})
