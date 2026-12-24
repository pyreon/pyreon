import { h, type VNodeChild } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { provideQueryClient, QueryClient, useQueryClient } from '../index'

test('provideQueryClient provides the client and connects it to focus and network while the component is mounted', () => {
  const client = new QueryClient()
  const calls: string[] = []
  client.mount = () => void calls.push('mount')
  client.unmount = () => void calls.push('unmount')
  let seen: unknown
  let own: unknown
  const Child = () => {
    seen = useQueryClient()

    return null
  }
  const App = (props: { children?: VNodeChild }) => {
    provideQueryClient(client)
    own = useQueryClient()

    return h('main', null, props.children)
  }
  const unmount = mount(h(App, null, h(Child, null)), document.createElement('div'))
  expect(seen).toBe(client)
  expect(own).toBe(client)
  expect(calls).toEqual(['mount'])
  unmount()
  expect(calls).toEqual(['mount', 'unmount'])
})
