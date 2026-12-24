/**
 * `_openBatch` / `_closeBatch` (internal) are `batch(fn)` split into its
 * prologue and epilogue so a caller can batch plain code without a closure
 * (`@pyreon/store`'s object-form `patch()`). The contract:
 * `_openBatch(); try { body } catch (err) { _failBatch(err) } finally { _closeBatch() }`
 * behaves EXACTLY like `batch(() => body)`. Every spec runs both forms side by side and asserts the
 * same observable trace, so a core that changes one and not the other fails.
 */
import { batch } from '../batch'
import { _bind, effect, setErrorHandler } from '../effect'
import { _closeBatch, _failBatch, _openBatch } from '../internal'
import { signal } from '../signal'

type Runner = (body: () => void) => void

const viaBatch: Runner = (body) => batch(body)

const viaPair: Runner = (body) => {
  _openBatch()
  try {
    body()
  } catch (err) {
    _failBatch(err)
  } finally {
    _closeBatch()
  }
}

function trace(run: Runner, body: (a: ReturnType<typeof signal<number>>, b: ReturnType<typeof signal<number>>, log: string[]) => void): string[] {
  const a = signal(0)
  const b = signal(0)
  const log: string[] = []
  const stop = effect(() => {
    log.push(`effect ${a()}+${b()}`)
  })
  log.length = 0
  try {
    run(() => body(a, b, log))
  } catch (err) {
    log.push(`threw ${(err as Error).message}`)
  }
  // After the window: a plain write must fire the effect synchronously — the
  // depth is back to 0 (a leaked window would defer it forever).
  a.set(100)
  stop.dispose()

  return log
}

describe('_openBatch / _closeBatch ≡ batch(fn)', () => {
  it('defers effects to ONE flush when the window closes', () => {
    const body = (a: { set(v: number): void }, b: { set(v: number): void }, log: string[]) => {
      a.set(1)
      b.set(2)
      log.push('end of body')
    }
    const expected = ['end of body', 'effect 1+2', 'effect 100+2']
    expect(trace(viaBatch, body)).toEqual(expected)
    expect(trace(viaPair, body)).toEqual(expected)
  })

  it('a throwing body restores the depth and still flushes the writes that landed, once', () => {
    const body = (a: { set(v: number): void }) => {
      a.set(1)
      throw new Error('boom')
    }
    const expected = ['effect 1+0', 'threw boom', 'effect 100+0']
    expect(trace(viaBatch, body)).toEqual(expected)
    expect(trace(viaPair, body)).toEqual(expected)
  })

  it('a throwing body and a throwing reader: the caller gets the error of the body, the handler the other', () => {
    setErrorHandler((err) => reported.push((err as Error).message))
    const reported: string[] = []
    for (const run of [viaBatch, viaPair]) {
      const s = signal(0)
      _bind(() => {
        if (s() === 1) throw new Error('reader')
      })
      const body = (a: { set(v: number): void }) => {
        a.set(1)
        s.set(1)
        throw new Error('body')
      }
      expect(trace(run, body)).toEqual(['effect 1+0', 'threw body', 'effect 100+0'])
    }
    expect(reported).toEqual(['reader', 'reader'])
    setErrorHandler((err) => console.error('[pyreon] Unhandled effect error:', err))
  })

  it('a nested batch() or nested pair only flushes with the outermost window', () => {
    for (const inner of [viaBatch, viaPair]) {
      const body = (a: { set(v: number): void }, b: { set(v: number): void }, log: string[]) => {
        inner(() => a.set(1))
        log.push('after inner')
        b.set(2)
      }
      const expected = ['after inner', 'effect 1+2', 'effect 100+2']
      expect(trace(viaBatch, body)).toEqual(expected)
      expect(trace(viaPair, body)).toEqual(expected)
    }
  })

  it('a write made by an effect during the flush cascades within the same flush', () => {
    const run = (r: Runner) => {
      const a = signal(0)
      const b = signal(0)
      const log: string[] = []
      const e1 = effect(() => {
        if (a() === 1) b.set(10)
      })
      const e2 = effect(() => {
        log.push(`b=${b()}`)
      })
      log.length = 0
      r(() => a.set(1))
      log.push('closed')
      e1.dispose()
      e2.dispose()

      return log
    }
    expect(run(viaPair)).toEqual(run(viaBatch))
    expect(run(viaPair)).toEqual(['b=10', 'closed'])
  })
})
