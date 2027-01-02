/**
 * What an app shows in a place of one of our components, in an app that is written for Solid, Svelte or Vue. Its component
 * prepares an element of its own when it is mounted, as a tooltip, a chart or a drag library does. So the element on the page
 * has to be one that a mount has prepared, and each mount that is over has to have ended.
 */
import { createCalendar } from '@pyreon/calendar'
import { Calendar } from '@pyreon/calendar/components'
import { _rp, type VNodeChild } from '@pyreon/core'
import { Util } from '@pyreon/elements'
import * as flow from '@pyreon/flow'
import { mount } from '@pyreon/runtime-dom'
import { query } from '@pyreon/test-utils'
import { FileDrop } from '@pyreon/upload/components'
import { Tabs } from '@pyreon/zero-content'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Make = (type: unknown, props: Record<string, unknown>) => VNodeChild

interface Log {
  mounts: number
  ends: number
}

interface Layer {
  jsx: Make
  /** A component of the app with the prop `text`, which writes its mounts and ends down. */
  part: (log: Log) => unknown
  /** A state of the app. What reads it runs again when it changes. */
  state: (first: string) => [read: () => string, write: (next: string) => unknown]
}

/** What a part does in `onMount`, and what it draws. */
const prepared = (jsx: Make, log: Log) => {
  let el: HTMLElement | undefined

  return {
    start: () => {
      log.mounts++
      el!.dataset.ready = 'yes'
    },
    end: () => {
      log.ends++
    },
    draw: (text: unknown) => jsx('b', { ref: (now: HTMLElement | null) => (el = now ?? el), children: text }),
  }
}

/** The layer that is loaded last is the one that the framework asks. So each is loaded in front of its test. */
const layers: Record<string, () => Promise<Layer>> = {
  Solid: async () => {
    const { createSignal, onCleanup, onMount } = await import('@pyreon/solid-compat')
    const jsx = (await import('@pyreon/solid-compat/jsx-runtime')).jsx as Make

    return {
      jsx,
      state: (first) => createSignal(first),
      part: (log) => (props: { text: string }) => {
        const own = prepared(jsx, log)
        onMount(own.start)
        onCleanup(own.end)

        return own.draw(props.text)
      },
    }
  },
  Svelte: async () => {
    const { onDestroy, onMount, writable } = await import('@pyreon/svelte-compat')
    const jsx = (await import('@pyreon/svelte-compat/jsx-runtime')).jsx as Make

    return {
      jsx,
      state: (first) => {
        const store = writable(first)

        return [
          () => {
            let now = first
            store.subscribe((next) => (now = next))

            return now
          },
          store.set,
        ]
      },
      part: (log) => (props: { text: string }) => {
        const own = prepared(jsx, log)
        onMount(own.start)
        onDestroy(own.end)

        return own.draw(props.text)
      },
    }
  },
  Vue: async () => {
    const { defineComponent, onMounted, onUnmounted, ref } = await import('@pyreon/vue-compat')
    const jsx = (await import('@pyreon/vue-compat/jsx-runtime')).jsx as Make

    return {
      jsx,
      state: (first) => {
        const state = ref(first)

        return [() => state.value, (next) => (state.value = next)]
      },
      part: (log) =>
        defineComponent({
          props: ['text'],
          setup: (props: { text: string }) => {
            const own = prepared(jsx, log)
            onMounted(own.start)
            onUnmounted(own.end)

            return () => own.draw(props.text)
          },
        } as never),
    }
  },
}

/** `content` is what the app shows there. It reads a state of the app, so the compiler writes `_rp` for the prop. */
const places: Record<string, (jsx: Make, content: () => VNodeChild) => VNodeChild> = {
  'the children of <FileDrop>': (jsx, content) => jsx(FileDrop, { children: content }),
  'a panel of <Tabs>': (jsx, content) =>
    jsx(Tabs, { items: _rp(() => [{ label: 'one', content: content() }]) }),
  'a node type of <Flow>': (jsx, content) =>
    jsx(flow.Flow, {
      instance: flow.createFlow({ nodes: [{ id: 'a', type: 'task', position: { x: 0, y: 0 }, data: {} }], edges: [] }),
      nodeTypes: _rp(() => {
        const node = content()

        return { task: () => node }
      }),
    }),
  'an event of <Calendar>': (jsx, content) =>
    jsx(Calendar, {
      calendar: createCalendar({
        events: () => [{ id: 'a', title: 'a', start: '2026-11-18T09:00', end: '2026-11-18T10:00' }],
        date: '2026-11-18',
        view: 'month',
      }),
      renderEvent: content,
    }),
  'the children of <Util>, which `render` of ui-core shows': (jsx, content) => jsx(Util, { className: 'own', children: content }),
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 5))

beforeEach(() => {
  // Development builds warn about a second layer on the page.
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe.each(Object.keys(layers))('in an app that is written for %s', (name) => {
  it.each(Object.keys(places))('the part on the page is a mounted one: %s', async (place) => {
    const { jsx, part, state } = await layers[name]!()
    const log: Log = { mounts: 0, ends: 0 }
    const Part = part(log)
    const [title, setTitle] = state('one')
    const App = () => places[place]!(jsx, () => jsx(Part, { text: title() }))
    const stop = mount(jsx(App, {}), document.body.appendChild(document.createElement('div')))
    await settled()

    for (const text of ['one', 'two', 'three']) {
      setTitle(text)
      await settled()
      expect(query(document.body, 'b').textContent).toBe(text)
      expect(query(document.body, 'b').dataset.ready).toBe('yes')
      expect(log.mounts - log.ends).toBe(1)
    }
    stop()
    await settled()
    expect(log.ends).toBe(log.mounts)
  })
})
