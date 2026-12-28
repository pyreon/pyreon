/** `resetScope('user')` and a chart outside `<UserScope>`: while its data throws it keeps the old picture, so the reset fails. */
import { h } from '@pyreon/core'
import { resetScope, setErrorHandler, signal } from '@pyreon/reactivity'
import { _resetState } from '@pyreon/reactivity/internal'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { canvasHost, type CanvasHostSpec } from '../engine/canvas-host'
import { PlotChart } from '../engine/Chart'
import { line } from '../engine/marks'
import type { Rect } from '../engine/types'

const undo: (() => void)[] = []
/** What was painted. */
let painted: string[]

beforeEach(() => {
  painted = []
  const context = new Proxy({} as Record<string | symbol, unknown>, {
    get: (own, key) => {
      if (key === 'measureText') return (text: string) => ({ width: text.length * 6 })
      if (key === 'fillText') return (text: string) => painted.push(text)

      return key in own ? own[key] : () => undefined
    },
    set: (own, key, value) => {
      own[key] = value

      return true
    },
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => context) as never)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  setErrorHandler(() => {})
})

afterEach(() => {
  for (const fn of undo.splice(0).reverse()) fn()
  // After a reset that failed, every page that comes stays empty.
  _resetState().joins = undefined
  vi.restoreAllMocks()
})

type User = { visits: { day: string; n: number }[] } | null

const charts: Record<string, (user: () => User) => ReturnType<typeof h>> = {
  'a plot': (user) =>
    h(PlotChart<{ day: string; n: number }>, {
      data: () => user()!.visits,
      x: (d: { day: string }) => d.day,
      marks: [line<{ day: string; n: number }>((d) => d.n)],
      title: 'Visits',
      width: 400,
      height: 200,
      animate: false,
    }),
  'a family': (user) => {
    const spec: CanvasHostSpec<{ box: Rect; days: string[] }> = {
      props: { title: 'Visits', width: 300, height: 150, animate: false },
      defaultHeight: 150,
      caption: 'Visits',
      track: () => void user(),
      layout: (box) => ({ box, days: user()!.visits.map((visit) => visit.day) }),
      render: ({ box, days }) => {
        painted.push(...days)

        return [{ kind: 'rect', rect: { x: box.x, y: box.y, w: 10, h: 10 }, fill: '#000' }]
      },
      legend: () => [],
      a11y: () => ({ categories: ['c'], series: [{ label: 'v', values: [1], kind: 'bars' }] }),
    }

    return h(() => canvasHost(spec), null)
  },
}

it.each(Object.keys(charts))('%s of a user who is gone', async (kind) => {
  const user = signal<User>({ visits: [{ day: 'Mon', n: 1 }, { day: 'Tue', n: 2 }] })
  const el = document.createElement('div')
  document.body.append(el)
  undo.push(() => el.remove(), mount(charts[kind]!(user), el))
  await new Promise((r) => setTimeout(r, 20))
  expect(painted).toContain('Mon')
  user.set(null)
  await expect(resetScope('user')).rejects.toThrow(/of the resets failed/)
})
