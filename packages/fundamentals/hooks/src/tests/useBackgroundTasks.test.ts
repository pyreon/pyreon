// useBackgroundTasks — the web half of the BG-1 vocabulary. The member
// semantics mirror the native containers exactly (Kotlin
// PyreonBackgroundTasksTest.kt, Swift PyreonBackgroundTasksTests.swift):
// a one-off runs once and leaves `isScheduled`, scheduling a name again
// replaces it, periodic tasks clamp to 15 minutes, `cancel` is a no-op for an
// unknown name, and the owner going away cancels everything. The web runs
// tasks only while the page is open, which a one-time dev warning says.

import { effect, effectScope } from '@pyreon/reactivity'
import { MIN_PERIODIC_MINUTES, useBackgroundTasks } from '../useBackgroundTasks'

describe('useBackgroundTasks — the web half of PyreonBackgroundTasks', () => {
  let warn: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    vi.useFakeTimers()
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    warn.mockRestore()
    vi.useRealTimers()
  })

  // First in the file: the warning is once per process, so later tests would find it spent.
  it('names the web limitation once, in development', () => {
    const a = useBackgroundTasks()
    a.schedule('x', () => {})
    a.schedulePeriodic('y', 15, () => {})
    useBackgroundTasks().schedule('z', () => {})
    a.cancel('y')
    vi.runAllTimers()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]![0])).toContain('[Pyreon] useBackgroundTasks: the web has no background execution')
  })

  it('a one-off task runs once, later, and leaves the scheduled set', () => {
    const bg = useBackgroundTasks()
    let hits = 0
    bg.schedule('sync', () => {
      hits++
    })
    expect(hits, 'schedule defers the run').toBe(0)
    expect(bg.isScheduled('sync')).toBe(true)
    vi.runAllTimers()
    expect(hits).toBe(1)
    expect(bg.runs()).toBe(1)
    expect(bg.lastRun()).toBe('sync')
    expect(bg.isScheduled('sync')).toBe(false)
    vi.runAllTimers()
    expect(hits, 'a one-off never runs twice').toBe(1)
  })

  it('scheduling a name again replaces the earlier task', () => {
    const bg = useBackgroundTasks()
    const seen: string[] = []
    bg.schedule('job', () => seen.push('first'))
    bg.schedule('job', () => seen.push('second'))
    vi.runAllTimers()
    expect(seen).toEqual(['second'])
    expect(bg.runs()).toBe(1)
  })

  it('a periodic task clamps to 15 minutes, repeats, and stops on cancel', () => {
    const bg = useBackgroundTasks()
    let hits = 0
    bg.schedulePeriodic('refresh', 1, () => {
      hits++
    })
    vi.advanceTimersByTime(14 * 60_000)
    expect(hits, 'a 1-minute period is clamped to 15').toBe(0)
    vi.advanceTimersByTime(MIN_PERIODIC_MINUTES * 60_000)
    expect(hits).toBe(1)
    vi.advanceTimersByTime(MIN_PERIODIC_MINUTES * 60_000)
    expect(hits).toBe(2)
    expect(bg.isScheduled('refresh')).toBe(true)
    bg.cancel('refresh')
    expect(bg.isScheduled('refresh')).toBe(false)
    vi.advanceTimersByTime(60 * 60_000)
    expect(hits).toBe(2)
    bg.cancel('refresh')
    bg.cancel('never-scheduled')
  })

  it('the owner going away cancels every pending task', () => {
    const scope = effectScope()
    let bg!: ReturnType<typeof useBackgroundTasks>
    let hits = 0
    scope.runInScope(() => {
      bg = useBackgroundTasks()
    })
    bg.schedule('a', () => hits++)
    bg.schedulePeriodic('b', 30, () => hits++)
    scope.dispose()
    vi.advanceTimersByTime(2 * 60 * 60_000)
    expect(hits).toBe(0)
  })

  it('the members are live reactive reads', () => {
    const bg = useBackgroundTasks()
    const seen: string[] = []
    const fx = effect(() => {
      seen.push(`${bg.runs()}:${bg.lastRun() || '-'}:${bg.isScheduled('sync')}`)
    })
    bg.schedule('sync', () => {})
    vi.runAllTimers()
    fx.dispose()
    expect(seen).toEqual(['0:-:false', '0:-:true', '1:sync:false'])
  })
})
