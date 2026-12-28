/**
 * An element that is open from the first render in the browser looks as after a
 * fresh mount, whether the server sent it hidden or open. `hidden` and `open`
 * are what the server renders for the page (`hidden-on-the-server.test.tsx`
 * runs the server itself, without the compiler).
 */
import type { Ref, VNodeChild } from '@pyreon/core'
import { h } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { hydrateRoot, mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fade, kinetic } from '../index'
import Transition from '../Transition'

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

type Show = { show: () => boolean }
type Own = { ref?: Ref<HTMLElement>; class?: string; style?: object; children?: VNodeChild }

const Fade = kinetic('div').preset(fade)
const Classes = kinetic('div').leaveClass({ active: 'leave', to: 'gone' })
const Panel = kinetic('div').collapse()

/** Has its own class and style next to what it is given. */
const Card = (props: Own) => (
  <section ref={props.ref as never} class={['card', 'transform', props.class]} style={{ marginTop: '5px', color: 'blue' }}>
    {props.children}
  </section>
)

/** Puts what it is given under another name, and its own colour last. */
const Mapped = (props: Own) => (
  <section ref={props.ref as never} class={props.class === 'big' ? 'Big' : props.class} style={{ ...props.style, color: 'blue' }}>
    {props.children}
  </section>
)

const down = { enterStyle: { opacity: 0, marginTop: 10 }, enterToStyle: { opacity: 1, marginTop: 0 } }

interface Page {
  open: string
  hidden: string
  page: (props: Show) => VNodeChild
}

const PAGES: Record<string, Page> = {
  'a preset': {
    open: '<div>text</div>',
    hidden: '<div style="opacity: 0">text</div>',
    page: (props) => h(Fade, props, 'text'),
  },
  'a class': {
    open: '<div>text</div>',
    hidden: '<div class="gone">text</div>',
    page: (props) => h(Classes, props, 'text'),
  },
  '.collapse()': {
    open: '<div style="height: auto"><div>text</div></div>',
    hidden: '<div style="overflow: hidden; height: 0px"><div>text</div></div>',
    page: (props) => h(Panel, props, 'text'),
  },
  'a compiled child that has one of the hidden classes itself': {
    open: '<p class="transform card">text</p>',
    hidden: '<p class="transform card transform gone">text</p>',
    page: (props) => (
      <Transition show={props.show} enterFrom="transform gone" leaveTo="transform gone">
        <p class="transform card">text</p>
      </Transition>
    ),
  },
  'a compiled child that has the last of the hidden classes itself': {
    open: '<p class="there card">text</p>',
    hidden: '<p class="there card transform there">text</p>',
    page: (props) => (
      <Transition show={props.show} enterFrom="transform there" leaveTo="transform there">
        <p class="there card">text</p>
      </Transition>
    ),
  },
  'a component that has one of the hidden classes itself': {
    open: '<section class="card transform" style="margin-top: 5px; color: blue">text</section>',
    hidden: '<section class="card transform transform gone" style="margin-top: 5px; color: blue">text</section>',
    page: (props) => (
      <Transition show={props.show} enterFrom="transform gone" leaveTo="transform gone">
        <Card>text</Card>
      </Transition>
    ),
  },
  'a component with its own value for a hidden number': {
    open: '<section class="card transform" style="margin-top: 5px; color: blue">text</section>',
    hidden: '<section class="card transform" style="margin-top: 5px; color: blue">text</section>',
    page: (props) => (
      <Transition show={props.show} {...down}>
        <Card>text</Card>
      </Transition>
    ),
  },
  'a child with its own value for a hidden number': {
    open: '<p style="margin-top: 5px">text</p>',
    hidden: '<p style="margin-top: 10px; opacity: 0">text</p>',
    page: (props) => h(Transition, { ...props, ...down }, h('p', { style: { marginTop: 5 } }, 'text')),
  },
  'a component that maps its props': {
    open: '<section class="Big" style="color: blue">text</section>',
    hidden: '<section class="big gone" style="color: blue; opacity: 0">text</section>',
    page: (props) => (
      <Transition show={props.show} leaveTo="gone" enterStyle={{ opacity: 0 }}>
        <Mapped class="big" style={{ color: 'red' }}>text</Mapped>
      </Transition>
    ),
  },
  'a custom property and a shorthand': {
    open: '<p>text</p>',
    hidden: '<p style="--shift: 20px; margin: 10px; opacity: 0">text</p>',
    page: (props) => (
      <Transition show={props.show} enterStyle={{ '--shift': '20px', margin: 10, opacity: 0 } as never}>
        <p>text</p>
      </Transition>
    ),
  },
}

const seen = (host: HTMLElement) => {
  const el = host.firstElementChild as HTMLElement
  const now = getComputedStyle(el)

  return {
    text: el.textContent,
    class: [...el.classList].toSorted().join(' '),
    style: el.style.cssText.split('; ').toSorted().join('; '),
    look: [now.opacity, now.color, now.marginTop, now.marginLeft, now.overflow, now.getPropertyValue('--shift')],
  }
}

describe('open from the first render in the browser', () => {
  const sheet = document.createElement('style')
  sheet.textContent = '.gone { opacity: 0 }'
  let host: HTMLElement
  let fresh: HTMLElement
  beforeEach(() => {
    host = document.createElement('div')
    fresh = document.createElement('div')
    document.body.append(sheet, host, fresh)
  })
  afterEach(() => {
    host.remove()
    fresh.remove()
    sheet.remove()
  })

  const cases = Object.keys(PAGES).flatMap((name) => [[name, 'hidden'] as const, [name, 'open'] as const])

  it.each(cases)('%s, %s from the server', async (name, sent) => {
    const { page, [sent]: html } = PAGES[name]!
    host.innerHTML = html
    const dispose = hydrateRoot(host, page({ show: signal(true) }) as never)
    const disposeFresh = mount(page({ show: signal(true) }) as never, fresh)
    await wait(100)
    expect(seen(host)).toEqual(seen(fresh))
    dispose()
    disposeFresh()
  })

  it('a fade closes and opens again', async () => {
    host.innerHTML = PAGES['a preset']!.hidden
    const sent = host.firstElementChild as HTMLElement
    expect(getComputedStyle(sent).opacity).toBe('0')
    const show = signal(true)
    const dispose = hydrateRoot(host, h(Fade, { show }, 'text') as never)
    expect(getComputedStyle(host.firstElementChild as HTMLElement).opacity).toBe('1')
    show.set(false)
    await wait(700)
    show.set(true)
    await wait(700)
    expect(getComputedStyle(host.firstElementChild as HTMLElement).opacity).toBe('1')
    dispose()
  })
})
