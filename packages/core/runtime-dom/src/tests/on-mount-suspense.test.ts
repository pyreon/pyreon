/** `<Suspense>`: whose loads it waits for, and when the hooks of its content run (#5537). */
import { type ComponentFn, h, lazy, onMount, Suspense, SuspenseBoundaryContext, useContext, type VNodeChild } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { mount } from '../index'

let el: HTMLElement
let log: string[] = []
const settle = (): Promise<void> => new Promise((done) => setTimeout(done, 5))

beforeEach(() => {
  log = []
  el = document.body.appendChild(document.createElement('div'))
})

afterEach(() => el.remove())

function Probe(props: { name: string }): VNodeChild {
  let node: HTMLElement | null = null
  onMount(() => {
    log.push(`${props.name} ${node?.isConnected}`)
  })

  return h('i', { ref: (e: HTMLElement | null) => void (node = e ?? node) }, props.name)
}

/** A component whose code arrives when `arrive()` is called. */
function parted(name: string): { Part: ComponentFn; arrive: () => Promise<void> } {
  let give!: (module: { default: ComponentFn }) => void
  const Part = lazy(() => new Promise<{ default: ComponentFn }>((done) => (give = done))) as ComponentFn

  return {
    Part,
    arrive: async () => {
      give({ default: () => h(Probe, { name }) })
      await settle()
    },
  }
}

it('content that is ready is shown, although something in the fallback still loads', async () => {
  const content = parted('content')
  const spinner = parted('spinner')
  const stop = mount(h('main', null, h(Suspense, { fallback: () => h(spinner.Part, null) }, h(content.Part, null))), el)
  await settle()
  await content.arrive()
  expect(el.textContent).toBe('content')
  expect(log).toEqual(['content true'])
  await spinner.arrive()
  expect(el.textContent).toBe('content')
  expect(log).toEqual(['content true'])
  stop()
})

it('a <Suspense> around it waits for what loads in the fallback', async () => {
  const content = parted('content')
  const spinner = parted('spinner')
  const inner = h(Suspense, { fallback: () => h(spinner.Part, null) }, h(content.Part, null))
  const stop = mount(h('main', null, h(Suspense, { fallback: 'outer' }, h('section', null, h(Probe, { name: 'beside' }), inner))), el)
  await settle()
  expect(el.textContent).toBe('outer')
  expect(log).toEqual([])
  await spinner.arrive()
  expect(el.textContent).toBe('besidespinner')
  expect(log).toEqual(['beside true', 'spinner true'])
  await content.arrive()
  expect(el.textContent).toBe('besidecontent')
  expect(log).toEqual(['beside true', 'spinner true', 'content true'])
  stop()
})

it('a load that is over before the content leaves the page: its hooks run once, and the content stays', () => {
  const open = signal(false)
  let end: (() => void) | undefined
  /** Loads something for as long as somebody outside wants it. */
  const Loads = () => {
    end = useContext(SuspenseBoundaryContext)!.register(new Promise(() => {}))

    return null
  }
  const Outside = () => {
    onMount(() => {
      log.push(`outside, content: ${el.querySelector('i')?.isConnected}`)
      end!()
    })

    return null
  }
  const content = h('div', null, () => (open() ? h('p', null, h(Probe, { name: 'field' }), h(Loads, null)) : null))
  const page = h('main', null, h(Suspense, { fallback: 'waits' }, content), () => (open() ? h(Outside, null) : null))
  const stop = mount(page, el)
  open.set(true)
  expect(log).toEqual(['outside, content: true', 'field true'])
  expect(el.textContent).toBe('field')
  stop()
})

it('content that goes off the page a second time keeps its hooks done', async () => {
  const first = parted('first')
  const second = parted('second')
  const more = signal(false)
  const page = h('div', null, h(first.Part, null), () => (more() ? h(second.Part, null) : null))
  const stop = mount(h('main', null, h(Suspense, { fallback: 'waits' }, page)), el)
  await settle()
  await first.arrive()
  expect(log).toEqual(['first true'])
  more.set(true)
  await settle()
  expect(el.textContent).toBe('waits')
  await second.arrive()
  expect(el.textContent).toBe('firstsecond')
  expect(log).toEqual(['first true', 'second true'])
  stop()
})
