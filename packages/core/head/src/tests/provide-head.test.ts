import { h, type VNodeChild } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { createHeadContext, type HeadContextValue, provideHead, useHead } from '../index'

test('provideHead collects the tags below it: into the context it gets, else the one in scope, else a new one', () => {
  const contexts: HeadContextValue[] = []
  const Page = (props: { title: string }) => {
    useHead({ title: props.title })

    return null
  }
  const Scope = (props: { context?: HeadContextValue; children?: VNodeChild }) => {
    contexts.push(provideHead(props.context))

    return h('div', null, props.children)
  }
  const own = createHeadContext()
  const el = document.createElement('div')
  const unmount = mount(h(Scope, null, h(Scope, null), h(Scope, { context: own }, h(Page, { title: 'Own' }))), el)
  expect(contexts).toHaveLength(3)
  expect(contexts[1]).toBe(contexts[0])
  expect(contexts[2]).toBe(own)
  expect(own.resolveTitleTemplate, 'a context').toBeDefined()
  expect(own.resolve().some((tag) => tag.children === 'Own')).toBe(true)
  expect(contexts[0]!.resolve()).toHaveLength(0)
  unmount()
})
