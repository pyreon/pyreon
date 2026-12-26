// A hook with a `start()` begins something that lasts: a push connection, a GPS watch, a microphone. It ends with the
// component, no matter when `start()` was called, and a `start()` that comes after the component is gone begins nothing.
import { h, onMount } from '@pyreon/core'
import { mount } from '@pyreon/runtime-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAudioRecorder } from '../useAudioRecorder'
import { useBackgroundTasks } from '../useBackgroundTasks'
import { useBluetooth } from '../useBluetooth'
import { useCrashReporter } from '../useCrashReporter'
import { useDeviceMotion } from '../useDeviceMotion'
import { useGeolocation } from '../useGeolocation'
import { usePush, type PyreonPushHandlers } from '../usePush'
import { useScrollLock } from '../useScrollLock'
import { useSpeech } from '../useSpeech'
import { useWakeLock } from '../useWakeLock'
import { useWebSocket } from '../useWebSocket'

/** What runs now, by a name of its own: a listener, a watch, a stream. */
let running: Set<unknown>
/** How often something was begun. */
let begun = 0

const begin = <T>(what: T): T => {
  begun++
  running.add(what)

  return what
}

const end = (what: unknown) => void running.delete(what)
const settle = () => new Promise((resolve) => setTimeout(resolve))

beforeEach(() => {
  running = new Set()
  begun = 0
  const { addEventListener, removeEventListener } = window
  vi.spyOn(window, 'addEventListener').mockImplementation((type: string, listener: unknown) => {
    if (['error', 'unhandledrejection', 'devicemotion'].includes(type)) begin(`${type} listener`)
    else addEventListener.call(window, type, listener as EventListener)
  })
  vi.spyOn(window, 'removeEventListener').mockImplementation((type: string, listener: unknown) => {
    end(`${type} listener`)
    removeEventListener.call(window, type, listener as EventListener)
  })
  let watches = 0
  vi.stubGlobal('navigator', {
    geolocation: { watchPosition: () => begin(++watches), clearWatch: end },
    mediaDevices: {
      getUserMedia: async () => {
        const track = { stop: () => end(track) }
        begin(track)

        return { getTracks: () => [track] }
      },
    },
    wakeLock: {
      request: async () => {
        const lock = { release: async () => end(lock) }

        return begin(lock)
      },
    },
    // The chooser of the browser stays open.
    bluetooth: { requestDevice: () => new Promise(() => void begun++) },
  })
  vi.stubGlobal('DeviceMotionEvent', class {})
  vi.stubGlobal(
    'MediaRecorder',
    class {
      start() {}
    },
  )
  vi.stubGlobal(
    'WebSocket',
    class {
      constructor() {
        begin(this)
      }

      close() {
        end(this)
      }
    },
  )
  vi.stubGlobal('setInterval', () => begin(`timer ${++watches}`))
  vi.stubGlobal('clearInterval', end)
  vi.stubGlobal('SpeechSynthesisUtterance', class {})
  vi.stubGlobal('speechSynthesis', { speak: () => begin('voice'), cancel: () => end('voice') })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const connect = (_handlers: PyreonPushHandlers) => {
  const connection = begin({})

  return () => end(connection)
}
/** Each hook, as a function that calls it and returns its `start()`. */

const hooks: Record<string, () => () => unknown> = {
  'usePush().start': () => {
    const push = usePush()

    return () => push.start(connect)
  },
  'useCrashReporter().start': () => useCrashReporter().start,
  'useGeolocation().start': () => useGeolocation().start,
  'useDeviceMotion().start': () => useDeviceMotion().start,
  'useAudioRecorder().start': () => useAudioRecorder().start,
  'useWakeLock().request': () => useWakeLock().request,
  'useWebSocket().connect': () => useWebSocket('wss://example.com', { autoConnect: false }).connect,
  'useSpeech().speak': () => {
    const speech = useSpeech()

    return () => speech.speak('Hello')
  },
  'useBackgroundTasks().schedulePeriodic': () => {
    const tasks = useBackgroundTasks()

    return () => tasks.schedulePeriodic('refresh', 15, () => {})
  },
}

/** Mount a component that calls the hook, and start it at one of three times. */
function page(hook: () => () => unknown, when: 'body' | 'onMount' | 'click') {
  let start!: () => unknown
  const Page = () => {
    start = hook()
    if (when === 'body') start()
    if (when === 'onMount') onMount(() => void start())

    return h('button', { onClick: () => start() }, 'Start')
  }
  const host = document.createElement('div')
  document.body.append(host)
  const unmount = mount(h(Page, null), host)
  if (when === 'click') host.querySelector('button')!.click()

  return {
    start: () => start(),
    remove: () => {
      unmount()
      host.remove()
    },
  }
}

for (const [name, hook] of Object.entries(hooks)) {
  describe(name, () => {
    for (const when of ['body', 'onMount', 'click'] as const) {
      it(`called in ${when === 'body' ? 'the body' : when === 'click' ? 'a click handler' : when}: ends with the component`, async () => {
        const { remove } = page(hook, when)
        await settle()
        expect(running.size).toBeGreaterThan(0)
        remove()
        await settle()
        expect(running).toEqual(new Set())
      })
    }

    it('called after the component is gone: begins nothing', async () => {
      const { start, remove } = page(hook, 'click')
      await settle()
      remove()
      const before = begun
      const answer = await start()
      expect(begun).toBe(before)
      expect(running).toEqual(new Set())
      // Where the call has an answer, it is "did not start".
      expect(answer ?? false).toBe(false)
    })
  })
}

describe('useBluetooth().scan', () => {
  it('ends with the component, and opens no chooser for one that is gone', async () => {
    let bluetooth!: ReturnType<typeof useBluetooth>
    const { remove } = page(() => (bluetooth = useBluetooth()).scan, 'click')
    expect(bluetooth.scanning()).toBe(true)
    remove()
    expect(bluetooth.scanning()).toBe(false)
    const before = begun
    await bluetooth.scan()
    expect(begun).toBe(before)
    expect(bluetooth.scanning()).toBe(false)
  })
})

describe('useBackgroundTasks().schedule', () => {
  it('a task that waits for an idle moment of the browser ends with the component', () => {
    vi.stubGlobal('requestIdleCallback', () => begin('idle task'))
    vi.stubGlobal('cancelIdleCallback', end)
    const { start, remove } = page(() => {
      const tasks = useBackgroundTasks()

      return () => tasks.schedule('clean up', () => {})
    }, 'click')
    expect(running).toEqual(new Set(['idle task']))
    remove()
    expect(running).toEqual(new Set())
    start()
    expect(running).toEqual(new Set())
  })
})

describe('useScrollLock().lock', () => {
  it('ends with the component, and does not lock the page for one that is gone', () => {
    const { start, remove } = page(() => useScrollLock().lock, 'click')
    expect(document.body.style.overflow).toBe('hidden')
    remove()
    expect(document.body.style.overflow).toBe('')
    start()
    expect(document.body.style.overflow).toBe('')
  })
})

describe('usePush().start', () => {
  function mounted(register: (handlers: PyreonPushHandlers) => () => void) {
    let push!: ReturnType<typeof usePush>
    const { remove } = page(() => {
      push = usePush()

      return () => push.start(register)
    }, 'onMount')

    return { push, remove }
  }

  it('the returned function runs once when the component is removed', () => {
    const disconnect = vi.fn()
    const { push, remove } = mounted(() => disconnect)
    expect(disconnect).not.toHaveBeenCalled()
    remove()
    expect(disconnect).toHaveBeenCalledTimes(1)
    expect(push.isRegistered()).toBe(false)
  })

  it('and not again after an earlier stop()', () => {
    const disconnect = vi.fn()
    const { push, remove } = mounted(() => disconnect)
    push.stop()
    expect(disconnect).toHaveBeenCalledTimes(1)
    remove()
    expect(disconnect).toHaveBeenCalledTimes(1)
  })

  it('runs when a handler stops the registration while it is made', () => {
    const disconnect = vi.fn()
    let push!: ReturnType<typeof usePush>
    const { remove } = page(() => {
      push = usePush()

      return () =>
        push.start((handlers) => {
          handlers.onAuthorization(false)
          if (!push.isAuthorized()) push.stop()

          return disconnect
        })
    }, 'onMount')
    expect(disconnect).toHaveBeenCalledTimes(1)
    expect(push.isRegistered()).toBe(false)
    remove()
    expect(disconnect).toHaveBeenCalledTimes(1)
  })
})
