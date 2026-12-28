/** A body that throws. What it had set up is over, and what the page shows goes on. For the layers of all five frameworks. */
import { onMount, onUnmount, registerErrorHandler, type VNodeChild } from '@pyreon/core'
import { effect, signal } from '@pyreon/reactivity'
import { _hasSubscribers } from '@pyreon/reactivity/internal'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, type MockInstance } from 'vitest'
import { spyOnErrors } from '../reported-errors'
import { broken } from './stage'

export interface FailingLayer {
  jsx: (type: () => VNodeChild, props: object) => VNodeChild
  /** The state of the layer, made in a body: its value now, and what changes it. */
  useNumber: () => [value: number, set: (value: number) => void]
}

const outside = signal(0)
let log: string[] = []
let root: HTMLElement
let set: (value: number) => void
let logged: MockInstance

const writeOutside = (): void => outside.update((n) => n + 1)

const lines = async (): Promise<string[]> => {
  await new Promise((resolve) => setTimeout(resolve, 10))

  return log.splice(0)
}

const start = (): void => {
  beforeEach(() => {
    log = []
    outside.set(0)
    root = document.createElement('div')
    logged = spyOnErrors()
  })

  afterEach(() => {
    logged.mockRestore()
  })
}

export function failedRunCases({ jsx, useNumber }: FailingLayer): void {
  describe('a later run that throws', () => {
    start()

    /** Its second run throws, after it has set everything up. */
    function Page(): VNodeChild {
      const [n, change] = useNumber()
      set = change
      effect(() => {
        log.push(`effect ${n}: ${outside()}`)
      })
      onUnmount(() => {
        log.push(`unmount ${n}`)
      })
      onMount(() => {
        log.push(`mount ${n}`)

        return () => {
          log.push(`mount ${n} ends`)
        }
      })
      if (n === 1) broken('boom')

      return jsx('p' as never, { children: `page ${n}` })
    }

    it('ends what it had set up, and the run on the page goes on', async () => {
      const stop = mount(jsx(Page, {}), root)
      expect(await lines()).toEqual(['effect 0: 0', 'mount 0'])

      set(1)
      expect(await lines()).toEqual(['effect 1: 0', 'unmount 1'])
      expect(root.textContent).toBe('page 0')
      writeOutside()
      expect(await lines()).toEqual(['effect 0: 1'])

      set(2)
      expect(await lines()).toEqual(['effect 2: 1', 'unmount 0', 'mount 0 ends', 'mount 2'])
      expect(root.textContent).toBe('page 2')
      writeOutside()
      expect(await lines()).toEqual(['effect 2: 2'])

      stop()
      expect(await lines()).toEqual(['unmount 2', 'mount 2 ends'])
      expect(_hasSubscribers(outside)).toBe(false)
    })

    it('leaves nothing when the component goes after it', async () => {
      const stop = mount(jsx(Page, {}), root)
      await lines()
      set(1)
      await lines()
      stop()
      expect(await lines()).toEqual(['unmount 0', 'mount 0 ends'])
      expect(_hasSubscribers(outside)).toBe(false)
    })
  })

  describe('a first run that throws', () => {
    start()

    it.each(['development', 'production'])('names the component to an error service in %s', (mode) => {
      vi.stubEnv('NODE_ENV', mode)
      const names: string[] = []
      const off = registerErrorHandler((report) => names.push(report.component))
      function Bad(): VNodeChild {
        return broken('boom')
      }
      try {
        mount(jsx(Bad, {}), root)()
      } finally {
        off()
        vi.unstubAllEnvs()
      }
      expect(names).toEqual(['Bad'])
    })
  })
}

export interface RebuildingLayer extends FailingLayer {
  /** The hook of the layer that runs once, when the component is on the page. */
  onceMounted: (fn: () => void) => void
  /** Its hooks for each update, in the order in which they run. */
  onUpdates?: (fn: () => void) => void
  /** Made in a body, it follows `read`. */
  watch?: (read: () => number) => void
}

/** For the layers that build the content of a component anew: Vue, Solid, Svelte. */
export function failedFirstRunCases({ jsx, useNumber, onceMounted, onUpdates, watch }: RebuildingLayer): void {
  describe('a first run that throws, with no boundary', () => {
    start()

    it('names the component, and a change of its state brings it back', async () => {
      function Bad(): VNodeChild {
        const [n, change] = useNumber()
        set = change
        onceMounted(() => {
          log.push(`mounted ${n}`)
        })
        onUpdates?.(() => {
          log.push(`update ${n}`)
        })
        if (n === 0) broken('boom')

        return jsx('p' as never, { children: `page ${n}` })
      }
      const stop = mount(jsx(Bad, {}), root)
      expect(logged.mock.calls[0]?.[0]).toBe('[Pyreon] <Bad> threw during setup:')
      expect(root.querySelector('pre')?.textContent).toContain('[Bad] boom')
      expect(await lines()).toEqual([])

      set(1)
      expect(await lines()).toEqual(['mounted 1'])
      expect(root.textContent).toBe('page 1')
      set(2)
      expect((await lines()).filter((line) => !line.startsWith('update'))).toEqual([])
      expect(root.textContent).toBe('page 2')
      stop()
    })

    if (!watch) return

    it('leaves no watcher when it goes', async () => {
      const Bad = (): VNodeChild => {
        watch(() => outside())
        broken('boom')
      }
      const stop = mount(jsx(Bad, {}), root)
      await lines()
      stop()
      await lines()
      expect(_hasSubscribers(outside)).toBe(false)
    })
  })
}
