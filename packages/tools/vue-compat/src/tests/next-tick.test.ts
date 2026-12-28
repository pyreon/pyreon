/** `nextTick()`, measured against `vue` 3.5.48 with the same cases. */
import { createApp, defineComponent, h, nextTick, type Ref, ref } from '../index'

describe('nextTick()', () => {
  let n: Ref<number>
  let el: HTMLElement
  let unmount: () => void

  beforeEach(() => {
    el = document.createElement('div')
    const Page = defineComponent({
      setup() {
        n = ref(1)

        return () => h('b', null, n.value)
      },
    })
    unmount = createApp(Page).mount(el)
  })

  afterEach(() => unmount())

  it('calls the callback when the page shows the change', async () => {
    n.value = 2
    const texts = [el.textContent]
    await nextTick(() => {
      texts.push(el.textContent)
    })
    expect(texts).toEqual(['1', '2'])
  })

  it('resolves with what the callback returns, and without one with nothing', async () => {
    const text: string = await nextTick(() => 'value')
    const length: number = await nextTick(async () => text.length)
    expect([text, length, await nextTick()]).toEqual(['value', 5, undefined])
  })

  it('rejects when the callback throws', async () => {
    await expect(
      nextTick(() => {
        throw new Error('in it')
      }),
    ).rejects.toThrow('in it')
  })
})
