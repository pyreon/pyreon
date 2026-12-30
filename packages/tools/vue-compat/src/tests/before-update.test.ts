/** `onBeforeUpdate()`, measured against `vue` 3.5.48 with the same cases. */
import type { ComponentFn, VNodeChild } from '@pyreon/core'
import { createApp, defineComponent, h, onBeforeUpdate, onErrorCaptured, onUpdated, type Ref, ref } from '../index'

const settle = () => new Promise((resolve) => setTimeout(resolve, 5))
const component = (setup: () => () => VNodeChild): ComponentFn => defineComponent({ setup })

let lines: string[]
let n: Ref<number>
let el: HTMLElement
let unmount: () => void

const show = async (setup: () => () => VNodeChild): Promise<void> => {
  unmount = createApp(component(setup)).mount(el)
  await settle()
}

beforeEach(() => {
  lines = []
  el = document.createElement('div')
})

afterEach(() => unmount())

describe('onBeforeUpdate()', () => {
  it('runs before each update and not before the first render, while the old content stands', async () => {
    await show(() => {
      n = ref(1)
      const note = (when: string) => () => void lines.push(`${when}: ${el.textContent} of ${n.value}`)
      onBeforeUpdate(note('first'))
      onBeforeUpdate(note('second'))
      onUpdated(note('updated'))

      return () => {
        lines.push('render')

        return h('b', null, n.value)
      }
    })
    expect(lines.splice(0)).toEqual(['render'])
    for (const value of [2, 3]) {
      n.value = value
      await settle()
      expect(lines.splice(0)).toEqual([
        `first: ${value - 1} of ${value}`,
        `second: ${value - 1} of ${value}`,
        'render',
        `updated: ${value} of ${value}`,
      ])
    }
  })

  it('shows what it writes without another render', async () => {
    await show(() => {
      n = ref(1)
      const writes = ref(0)
      onBeforeUpdate(() => {
        writes.value += 1
      })

      return () => {
        lines.push(`${n.value} ${writes.value}`)

        return h('b', null, writes.value)
      }
    })
    n.value = 2
    await settle()
    expect(lines).toEqual(['1 0', '2 1'])
    n.value = 3
    await settle()
    expect(lines).toEqual(['1 0', '2 1', '3 2'])
  })

  it('goes on after one that throws, and its error goes to onErrorCaptured()', async () => {
    const Child = component(() => {
      n = ref(1)
      onBeforeUpdate(() => {
        throw new Error('failed')
      })
      onBeforeUpdate(() => void lines.push('next'))

      return () => h('b', null, n.value)
    })
    await show(() => {
      onErrorCaptured((error, _instance, info) => {
        lines.push(`${error.message} in ${info}`)

        return false
      })

      return () => h('p', null, h(Child, null))
    })
    n.value = 2
    await settle()
    expect(lines).toEqual(['failed in beforeUpdate hook', 'next'])
    expect(el.textContent).toBe('2')
  })

  it('does nothing outside a component', () => {
    expect(() => onBeforeUpdate(() => {})).not.toThrow()
  })
})

describe('onUpdated()', () => {
  it('runs once for several writes that only the page reads', async () => {
    let other!: Ref<number>
    await show(() => {
      n = ref(1)
      other = ref(1)
      onUpdated(() => void lines.push(`updated: ${el.textContent}`))

      return () => h('b', null, `${n.value} ${other.value}`)
    })
    n.value = 2
    other.value = 2
    other.value = 3
    await settle()
    expect(lines).toEqual(['updated: 2 3'])
  })
})
