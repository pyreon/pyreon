/**
 * What a component runs during a server render, measured against `vue` and
 * `@vue/server-renderer` 3.5.48: no mounted hook, a watcher that runs at once
 * runs once and is stopped, a `sync` one follows until the end, any other
 * never starts.
 */
import { renderToString, runWithRequestContext } from '@pyreon/runtime-server'
import { spyOnErrors } from '@pyreon/test-utils/reported-errors'
import { later, lateRequests, serverRenderers } from '@pyreon/test-utils/server'
import {
  createApp,
  defineAsyncComponent,
  defineComponent,
  h,
  inject,
  nextTick,
  onBeforeMount,
  onMounted,
  onUnmounted,
  provide,
  type Ref,
  ref,
  watch,
  watchEffect,
  watchPostEffect,
  watchSyncEffect,
} from '../index'
import { jsx } from '../jsx-runtime'

describe.each(serverRenderers(jsx))('vue-compat in %s', (_name, render) => {
  /** What `setup` logs; the component changes `n` from 0 to 1 at the end of its setup. */
  async function logged(setup: (log: (line: string) => void, n: Ref<number>) => void) {
    const lines: string[] = []
    const Page = defineComponent({
      setup() {
        const n = ref(0)
        setup((line) => void lines.push(line), n)
        n.value = 1
        lines.push('changed')

        return () => h('p', null, `n${n.value}`)
      },
    })
    expect(await render(Page)).toContain('<p>n1</p>')
    await later()

    return lines
  }

  it('mounts and unmounts nothing', async () => {
    expect(
      await logged((log) => {
        onBeforeMount(() => log('before mount'))
        onMounted(() => log('mounted'))
        onUnmounted(() => log('unmounted'))
      }),
    ).toEqual(['changed'])
  })

  it('never starts a watcher that would wait for a flush', async () => {
    expect(
      await logged((log, n) => {
        const stop = watch(n, (v) => log(`watch ${v}`))
        stop()
        watch([n], ([v]) => log(`watch all ${v}`), { flush: 'post' })
        watchPostEffect(() => log(`post effect ${n.value}`))
        watchEffect(() => log(`effect ${n.value}`), { flush: 'post' })
      }),
    ).toEqual(['changed'])
  })

  it('runs an immediate watcher once and cleans it up', async () => {
    expect(
      await logged((log, n) => {
        watch(
          n,
          (v, _old, onCleanup) => {
            log(`watch ${v}`)
            onCleanup(() => log('cleanup'))
          },
          { immediate: true },
        )
        watch([n], ([v]) => log(`watch all ${v}`), { immediate: true, flush: 'post' })
      }),
    ).toEqual(['watch 0', 'cleanup', 'watch all 0', 'changed'])
  })

  it('runs watchEffect once and cleans it up', async () => {
    expect(
      await logged((log, n) => {
        watchEffect((onCleanup) => {
          log(`effect ${n.value}`)
          onCleanup(() => log('cleanup'))
        })
      }),
    ).toEqual(['effect 0', 'cleanup', 'changed'])
  })

  it('lets a sync watcher follow every change until the render ends', async () => {
    expect(
      await logged((log, n) => {
        watch(n, (v) => log(`watch ${v}`), { flush: 'sync' })
        watchSyncEffect((onCleanup) => {
          log(`effect ${n.value}`)
          onCleanup(() => log('cleanup'))
        })
      }),
    ).toEqual(['effect 0', 'watch 1', 'cleanup', 'effect 1', 'changed', 'cleanup'])
  })
})

describe('vue-compat, when the request ends', () => {
  it.each(lateRequests)('a sync watcher of late content stops too: %s', async (_name, run) => {
    const shared = ref(0)
    const seen: number[] = []
    const Page = () => {
      watch(shared, (v) => void seen.push(v), { flush: 'sync' })
      shared.value++

      return h('p', null, 'page')
    }
    await run(() => jsx(Page, {}))
    const during = seen.length
    shared.value++

    expect(shared.value).toBe(2)
    expect(seen.length).toBe(during)
  })

  it('a setup that fails does not change what a watcher in a handler does', async () => {
    const Fails = () => {
      throw new Error('no page')
    }
    await renderToString(jsx(Fails, {})).catch(() => {})
    const n = ref(0)
    const seen: number[] = []
    await runWithRequestContext(async () => {
      watch(n, (v) => void seen.push(v))
      n.value = 1
    })

    expect(seen).toEqual([1])
  })

  it('the code of an async chunk stays alive after the request that loaded it', async () => {
    const Page = defineAsyncComponent(() => import('./fixtures/shared-state'))
    await renderToString(jsx(Page, {}))
    const { seen, source } = await import('./fixtures/shared-state')
    source.value = 1
    await nextTick()

    expect(seen).toEqual([0, 1])
  })
})

describe('provide and inject', () => {
  it('keeps no list of the keys', async () => {
    const keys = new Set<unknown>()
    const held = new Map<unknown, number>()
    const { set } = Map.prototype
    const spy = vi.spyOn(Map.prototype, 'set').mockImplementation(function (this: Map<unknown, unknown>, key, value) {
      if (keys.has(key)) set.call(held, this, (held.get(this) ?? 0) + 1)

      return set.call(this, key, value)
    })
    for (let i = 0; i < 5; i++) {
      const key = Symbol('key')
      keys.add(key)
      const Page = () => {
        provide(key, 'value')

        return null
      }
      await renderToString(jsx(Page, {}))
    }
    spy.mockRestore()

    expect(keys.size).toBe(5)
    expect(Math.max(...held.values())).toBe(1)
  })

  it('take a string or a symbol as the key, and the nearest value wins', async () => {
    const own = Symbol('own')
    const Reader = () => h('p', null, `${inject('text')} ${inject(own)} ${inject('nobody', 'default')}`)
    const Inner = () => {
      provide(own, 'inner')

      return h(Reader, null)
    }
    const Outer = () => {
      provide('text', 'outer')
      provide(own, 'outer')

      return h(Inner, null)
    }

    expect(await renderToString(jsx(Outer, {}))).toContain('<p>outer inner default</p>')
    expect(await renderToString(jsx(Reader, {}))).toContain('<p>undefined undefined default</p>')
  })
})

describe('vue-compat in a browser', () => {
  it('runs the last cleanup of a stopped watchEffect once', () => {
    const cleanup = vi.fn()
    const stop = watchEffect((onCleanup) => onCleanup(cleanup))
    stop()
    stop()

    expect(cleanup).toHaveBeenCalledTimes(1)
  })
  it('reports a hook that throws, and runs the others', () => {
    const report = spyOnErrors()
    const last = vi.fn()
    const Page = () => {
      onUnmounted(() => {
        throw new Error('no goodbye')
      })
      onUnmounted(last)

      return h('p', null, 'page')
    }
    createApp(Page).mount(document.createElement('div'))()

    expect(last).toHaveBeenCalledTimes(1)
    expect(report.mock.calls.flat().join(' ')).toContain('no goodbye')
    report.mockRestore()
  })
})
