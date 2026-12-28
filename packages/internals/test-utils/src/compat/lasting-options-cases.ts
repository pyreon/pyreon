/* oxlint-disable max-lines-per-function -- one list of cases: a layer runs them all with one call */
/** What a lasting part of a hook gets as its options, over the runs of a body. For all five layers. */
import type { VNodeChild } from '@pyreon/core'
import { effect, onScopeDispose, type Signal, signal } from '@pyreon/reactivity'
import { _lastingOn, _lastingWith } from '@pyreon/reactivity/internal'
import { mount } from '@pyreon/runtime-dom'
import { beforeEach, describe, expect, it } from 'vitest'

interface Runner {
  jsx: (type: unknown, props: Record<string, unknown>) => VNodeChild
  /** Called in a body: the number that `changes()` raises. */
  useCount: () => number
  /** Raise it `many` times, and wait for the page each time. */
  changes: (many: number) => Promise<void>
}

class Client {
  name = 'client'
  call = (): string => this.name
}

interface Options {
  size: number
  rows: { id: number }[]
  client: Client
  onDone?: (text: string) => string
  checks: { title: (text: string) => string }
  start?: number
}

export function lastingOptionsCases({ jsx, useCount, changes }: Runner): void {
  describe('the options of a lasting part', () => {
    let root: HTMLElement
    beforeEach(() => {
      root = document.createElement('div')
    })

    it('are those of the last run, whenever the part reads them', async () => {
      const client = new Client()
      const rows = [{ id: 1 }]
      const seen: unknown[] = []
      const optionsOf = (n: number): Options => ({
        size: n,
        rows,
        client,
        ...(n < 2 && { onDone: (text) => `${text} ${n}` }),
        checks: { title: (text) => `${text} is no title, ${n}` },
        ...(n === 2 && { start: 7 }),
      })
      const useIt = (given: Options) =>
        _lastingWith(useIt, given, (options, now) => {
          const { onDone, checks } = options
          effect(() => void seen.push(now().size))

          return { options, onDone: onDone!, title: { ...checks }.title, size: () => options.size }
        })
      let part!: ReturnType<typeof useIt>
      const parts = new Set<unknown>()
      const Page = (): VNodeChild => {
        const n = useCount()
        part = useIt(optionsOf(n))
        parts.add(part)

        return jsx('p', { children: `${n} ${part.size()}` })
      }
      const stop = mount(jsx(Page, {}), root)
      const told = (): unknown[] => [root.textContent, part.size(), part.onDone('sent'), part.title('x'), Object.keys(part.options), 'start' in part.options]
      const names = ['size', 'rows', 'client']
      // A body that runs reads what it has given itself.
      expect(told()).toEqual(['0 0', 0, 'sent 0', 'x is no title, 0', [...names, 'onDone', 'checks'], false])
      await changes(1)
      expect(told()).toEqual(['1 1', 1, 'sent 1', 'x is no title, 1', [...names, 'onDone', 'checks'], false])
      const { options } = part
      expect(options.onDone).toBe(options.onDone)
      await changes(1)
      expect(told()).toEqual(['2 2', 2, undefined, 'x is no title, 2', [...names, 'checks', 'start'], true])
      // Data is what the app has given, not a stand-in for it.
      expect([options.rows === rows, options.client === client, options.client.call()]).toEqual([true, true, 'client'])
      expect({ ...options }).toMatchObject({ size: 2, start: 7, rows, client })
      expect([seen, parts.size]).toEqual([[0, 1, 2], 1])
      stop()
    })

    it('may be a function, something that is no plain object, or nothing', async () => {
      const client = new Client()
      const useIt = <T>(given: T): T => _lastingWith(useIt, given, (options) => options)
      let got!: [(text: string) => string, Client, undefined]
      const Page = (): VNodeChild => {
        const n = useCount()
        got = [useIt((text: string) => `${text} ${n}`), useIt(client), useIt(undefined)]

        return String(n)
      }
      const stop = mount(jsx(Page, {}), root)
      const [call] = got
      await changes(2)
      expect([call('run'), got[0] === call, got[1] === client, got[2]]).toEqual(['run 2', true, true, undefined])
      stop()
    })

    it('may be a signal: all of it is that of the last run', async () => {
      const cells = [signal('first'), signal('second')]
      const useIt = (given: { cell: Signal<string> }) => _lastingWith(useIt, given, (options) => options.cell)
      let cell!: Signal<string>
      const Page = (): VNodeChild => {
        cell = useIt({ cell: cells[useCount() % 2]! })

        return cell()
      }
      const stop = mount(jsx(Page, {}), root)
      const [first] = [cell]
      await changes(1)
      expect([cell === first, cell(), cell.peek(), 'set' in cell, root.textContent]).toEqual([true, 'second', 'second', true, 'second'])
      cell.set('new')
      expect(cells.map((one) => one())).toEqual(['first', 'new'])
      stop()
    })

    it('do not move a part to something else: what it is for tells it apart', async () => {
      const [a, b] = [{ name: 'a' }, { name: 'b' }]
      const log: string[] = []
      const useIt = (what: { name: string }) =>
        _lastingWith([useIt, what], {}, () => {
          log.push(`makes ${what.name}`)
          onScopeDispose(() => log.push(`ends ${what.name}`))

          return what.name
        })
      const Page = (): VNodeChild => useIt(useCount() < 2 ? a : b)
      const stop = mount(jsx(Page, {}), root)
      await changes(1)
      expect(log).toEqual(['makes a'])
      await changes(1)
      expect([root.textContent, log]).toEqual(['b', ['makes a', 'makes b', 'ends a']])
      stop()
      expect(log.at(-1)).toBe('ends b')
    })

    it('bring the part in line before the body reads it, once in each run', async () => {
      const name = signal('a')
      const log: string[] = []
      const useIt = (given: () => { n: number; name: string }) =>
        _lastingOn(useIt, given, (options) => {
          const shown = signal<{ n: number; name: string } | null>(null)
          const follow = (): void => {
            const next = options()
            if (!next) return
            log.push(`${next.n} ${next.name}`)
            shown.set(next)
          }
          effect(follow)

          return [shown, follow]
        })
      let runs = 0
      const Page = (): VNodeChild => {
        if (++runs > 100) throw new Error('This body never rests.')
        const n = useCount()
        // Another object in each run, and the body reads what comes of it.
        const shown = useIt(() => ({ n, name: name() }))

        return jsx('p', { children: `${n}: ${shown()?.n} ${shown()?.name}` })
      }
      const stop = mount(jsx(Page, {}), root)
      expect(root.textContent).toBe('0: 0 a')
      await changes(2)
      expect([root.textContent, log, runs]).toEqual(['2: 2 a', ['0 a', '1 a', '2 a'], 3])
      // A signal that the options read is followed between the runs.
      name.set('b')
      expect(log).toEqual(['0 a', '1 a', '2 a', '2 b'])
      stop()
      name.set('c')
      expect(log).toHaveLength(4)
    })
  })
}
