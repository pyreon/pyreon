/** `onMounted` finds its element in the document, wherever its component is on the page (#5537). */
import { h, nativeCompat, type VNodeChild } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { onMounted } from '../index'
import { jsx } from '../jsx-runtime'

let el: HTMLElement | null = null
let log: string[] = []

function Field(props: { name: string }): VNodeChild {
  let input: HTMLElement | null = null
  onMounted(() => {
    log.push(`${props.name} ${input?.isConnected}`)
  })

  return h('input', { ref: (node: HTMLElement | null) => void (input = node ?? input) })
}

const NativeField = nativeCompat((props: { name: string }) => Field(props))

beforeEach(() => {
  log = []
  el = document.body.appendChild(document.createElement('div'))
})

afterEach(() => el?.remove())

it('in a component of Vue and in one of Pyreon, inside the elements of another component', async () => {
  const Page = () => jsx('main', { children: [jsx(Field as never, { name: 'own' }), jsx(NativeField as never, { name: 'native' })] })
  const stop = mount(h('section', null, jsx(Page, {}) as VNodeChild), el as HTMLElement)
  await new Promise((done) => setTimeout(done, 5))
  expect(log.toSorted()).toEqual(['native true', 'own true'])
  stop()
})
