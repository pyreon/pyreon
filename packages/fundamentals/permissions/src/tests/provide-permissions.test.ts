import { h, type VNodeChild } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { createPermissions, providePermissions, usePermissions } from '../index'

test('providePermissions in a component is what <PermissionsProvider> is around one', () => {
  const can = createPermissions({ 'posts.edit': false })
  const Edit = () => {
    const allowed = usePermissions()

    return h('b', null, () => String(allowed('posts.edit')))
  }
  const Admin = (props: { children?: VNodeChild }) => {
    providePermissions(can)

    return h('main', null, props.children)
  }
  const el = document.createElement('div')
  const unmount = mount(h(Admin, null, h(Edit, null)), el)
  expect(el.querySelector('b')!.textContent).toBe('false')
  can.set({ 'posts.edit': true })
  expect(el.querySelector('b')!.textContent).toBe('true')
  unmount()
})
