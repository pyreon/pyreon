import { batch, signal } from '@pyreon/reactivity'
import { _lasting } from '@pyreon/reactivity/internal'
import { onHookCleanup } from './lifecycle'

/**
 * Deferred work the platform runs when it allows — the cross-platform
 * background-work vocabulary. ONE shared source schedules a named task; what
 * runs it is the platform's own mechanism:
 *
 * | Target  | Runs a task with | Survives the app leaving the foreground |
 * | ------- | ---------------- | --------------------------------------- |
 * | Android | WorkManager (`OneTimeWorkRequest` / `PeriodicWorkRequest`, unique per name) | yes: WorkManager persists and runs it, including after a process restart while the scheduling screen is mounted again |
 * | iOS     | the main queue, in-process (a named compiler warning says so) | no: `BGTaskScheduler` needs a real device and an Info.plist allow-list, neither of which a Simulator test can prove |
 * | Web     | `requestIdleCallback` (else a 0 ms timer), `setInterval` for periodic | no: a page has no background execution; a dev warning names it once |
 *
 * Members mirror the native `PyreonBackgroundTasks` containers exactly:
 *
 * - `schedule(name, run)` — run `run` once, as soon as the platform allows.
 *   Scheduling a name that is already scheduled REPLACES it (WorkManager's
 *   `ExistingWorkPolicy.REPLACE`): the newest handler is the one that runs.
 * - `schedulePeriodic(name, everyMinutes, run)` — run `run` every
 *   `everyMinutes` (at least 15, WorkManager's floor, applied on every target
 *   so the three agree). Replaces an existing task of the same name.
 * - `cancel(name)` — unschedule; a no-op for an unknown name.
 * - `isScheduled(name)` — reactive: true from `schedule*` until a one-off task
 *   ran or the task was cancelled.
 * - `runs()` — how many task runs completed in this session; `lastRun()` — the
 *   name of the most recent one (`''` before any).
 *
 * A task's handler is synchronous (`() => void`): it may write signals and
 * start async work, but the platform counts the run as done when it returns.
 * The handlers live as long as the component that scheduled them; when it
 * unmounts, its tasks are cancelled on the web and on iOS, and on Android a
 * pending run waits (WorkManager retries it) until a screen schedules the name
 * again.
 */
export interface UseBackgroundTasksResult {
  /** Completed task runs in this session. */
  runs: () => number
  /** The name of the most recent completed run (`''` before any). */
  lastRun: () => string
  /** Is `name` scheduled (and, for a one-off task, not yet run)? Reactive. */
  isScheduled(name: string): boolean
  /** Run `run` once, as soon as the platform allows. Replaces a task of the same name. */
  schedule(name: string, run: () => void): void
  /** Run `run` every `everyMinutes` (minimum 15). Replaces a task of the same name. */
  schedulePeriodic(name: string, everyMinutes: number, run: () => void): void
  /** Unschedule `name`. A no-op when it is not scheduled. */
  cancel(name: string): void
}

/** WorkManager's minimum periodic interval, applied on every target. */
export const MIN_PERIODIC_MINUTES = 15

let warnedNoBackground = false

function warnNoBackground(): void {
  if (process.env.NODE_ENV !== 'production' && !warnedNoBackground) {
    warnedNoBackground = true
    console.warn(
      '[Pyreon] useBackgroundTasks: the web has no background execution, so a task runs only while this page is open (idle time for schedule(), a timer for schedulePeriodic()). Work that must happen after the page closes belongs on a server; on Android the same source runs through WorkManager.',
    )
  }
}

type Cancel = () => void

function deferOnce(run: () => void): Cancel {
  const w = globalThis as typeof globalThis & {
    requestIdleCallback?: (cb: () => void) => number
    cancelIdleCallback?: (id: number) => void
  }
  if (typeof w.requestIdleCallback === 'function' && typeof w.cancelIdleCallback === 'function') {
    const id = w.requestIdleCallback(run)
    return () => w.cancelIdleCallback!(id)
  }
  const id = setTimeout(run, 0)

  return () => clearTimeout(id)
}

/**
 * Schedule named deferred work. See {@link UseBackgroundTasksResult} for what
 * each platform runs it with.
 *
 * @example
 * ```tsx
 * const bg = useBackgroundTasks()
 * const synced = signal(0)
 *
 * <Button onPress={() => bg.schedule('sync', () => synced.set(synced() + 1))}>Sync later</Button>
 * <Text>Runs: {bg.runs()}</Text>
 * ```
 */
export function useBackgroundTasks(): UseBackgroundTasksResult {
  return _lasting(useBackgroundTasks, null, makeBackgroundTasks)
}

function makeBackgroundTasks(): UseBackgroundTasksResult {
  const runs = signal(0)
  const lastRun = signal('')
  const scheduled = signal<ReadonlySet<string>>(new Set())
  const pending = new Map<string, Cancel>()

  const unschedule = (name: string): void => {
    pending.get(name)?.()
    pending.delete(name)
    if (scheduled.peek().has(name)) {
      const next = new Set(scheduled.peek())
      next.delete(name)
      scheduled.set(next)
    }
  }

  const markScheduled = (name: string): void => {
    if (!scheduled.peek().has(name)) scheduled.set(new Set([...scheduled.peek(), name]))
  }

  const ran = (name: string): void => {
    batch(() => {
      runs.set(runs.peek() + 1)
      lastRun.set(name)
    })
  }

  const gone = onHookCleanup(() => {
    for (const cancel of pending.values()) cancel()
    pending.clear()
  })

  return {
    runs,
    lastRun,
    isScheduled(name) {
      return scheduled().has(name)
    },
    schedule(name, run) {
      if (gone()) return
      warnNoBackground()
      unschedule(name)
      markScheduled(name)
      pending.set(
        name,
        deferOnce(() => {
          pending.delete(name)
          batch(() => {
            unschedule(name)
            run()
            ran(name)
          })
        }),
      )
    },
    schedulePeriodic(name, everyMinutes, run) {
      if (gone()) return
      warnNoBackground()
      unschedule(name)
      markScheduled(name)
      const minutes = Math.max(MIN_PERIODIC_MINUTES, everyMinutes)
      const id = setInterval(() => {
        batch(() => {
          run()
          ran(name)
        })
      }, minutes * 60_000)
      pending.set(name, () => clearInterval(id))
    },
    cancel(name) {
      unschedule(name)
    },
  }
}
