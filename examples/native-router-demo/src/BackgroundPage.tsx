// @ts-nocheck — PMTC handles typing; see RouterApp.tsx.
//
// Background / push row (BG-1): named deferred work from one shared source.
//
//   Android — WorkManager. `schedule` enqueues unique one-off work and
//   `schedulePeriodic` unique periodic work; the WorkManager worker runs the
//   handler. BackgroundTasksInstrumentedTest drives WorkManager's own test
//   driver (androidx.work.testing) and checks both the rendered counters and
//   WorkManager's record of the work.
//   iOS — in-process (a named compiler warning says so: no BGTaskScheduler).
//   BackgroundTasksUITests asserts the one-off task runs and the periodic one
//   can be cancelled.
//   Web — idle time / a timer while the page is open (a dev warning says so).
import { useBackgroundTasks } from '@pyreon/hooks'
import { Button, Inline, Stack, Text } from '@pyreon/primitives'
import { signal } from '@pyreon/reactivity'
import { useNavigate } from '@pyreon/router'

export function BackgroundPage() {
  const navigate = useNavigate()
  const bg = useBackgroundTasks()
  const synced = signal(0)
  return (
    <Stack gap={2} padding={4} data-testid="background-page">
      <Text data-testid="bg-runs">Runs: {bg.runs()}</Text>
      <Text data-testid="bg-last">Last: {bg.lastRun() === '' ? 'none' : bg.lastRun()}</Text>
      <Text data-testid="bg-synced">Synced: {synced()}</Text>
      <Text data-testid="bg-sync-state">Sync: {bg.isScheduled('sync') ? 'scheduled' : 'idle'}</Text>
      <Text data-testid="bg-refresh-state">Refresh: {bg.isScheduled('refresh') ? 'scheduled' : 'idle'}</Text>
      <Inline gap={2}>
        <Button onPress={() => bg.schedule('sync', () => synced.set(synced() + 1))} data-testid="bg-schedule">
          Sync later
        </Button>
        <Button onPress={() => bg.schedulePeriodic('refresh', 15, () => synced.set(synced() + 10))} data-testid="bg-periodic">
          Refresh
        </Button>
      </Inline>
      <Inline gap={2}>
        <Button onPress={() => bg.cancel('refresh')} data-testid="bg-cancel">
          Stop refresh
        </Button>
        <Button onPress={() => navigate('/')}>Back to Home</Button>
      </Inline>
    </Stack>
  )
}
