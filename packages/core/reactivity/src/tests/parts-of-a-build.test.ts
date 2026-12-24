import { describe, expect, it, vi } from 'vitest'
import { onCleanup } from '../effect'
import { _isFlowControl, _markFlowControl } from '../flow-control'
import { effect, effectScope, signal } from '../index'
import {
  _abortOwnerFrame,
  _captureRun,
  _closeOwnerFrame,
  _dropRun,
  _leaveOwnerFrame,
  _of,
  _openOwnerFrame,
  _ownEnd,
  _recordOwned,
} from '../internal'
import { _setStoppedScopeAddHook } from '../scope'

/** What the renderer asks of a build that is set aside, handed on or ended by a throw. */
describe('the open owner frame', () => {
  it('ends what was recorded when the build throws, oldest first and once', () => {
    const order: string[] = []
    const mark = _openOwnerFrame()
    _recordOwned(() => order.push('first'))
    _recordOwned(() => order.push('second'))
    _abortOwnerFrame(mark)

    expect(order).toEqual(['first', 'second'])
    expect(_of).toEqual({ d: 0, l: [] })
  })

  it('has the end of a finished part in place of its content', () => {
    const content = vi.fn()
    const end = vi.fn()
    const mark = _openOwnerFrame()
    const part = _of.l.length
    _recordOwned(content)

    expect(_ownEnd(part, end)).toBe(end)
    _abortOwnerFrame(mark)
    expect(end).toHaveBeenCalledTimes(1)
    expect(content).not.toHaveBeenCalled()
  })

  it('records nothing outside a build', () => {
    const end = vi.fn()
    _recordOwned(end)

    expect(_ownEnd(0, end)).toBe(end)
    expect(_of).toEqual({ d: 0, l: [] })
    expect(end).not.toHaveBeenCalled()
  })

  it('leaves what it has to the frame around it', () => {
    const dispose = vi.fn()
    const outer = _openOwnerFrame()
    const inner = _openOwnerFrame()
    _recordOwned(dispose)
    _leaveOwnerFrame(inner)
    expect(dispose).not.toHaveBeenCalled()

    _abortOwnerFrame(outer)
    expect(dispose).toHaveBeenCalledTimes(1)
  })

  it('forgets what it has when no frame is around it, and on a normal end', () => {
    const dispose = vi.fn()
    const alone = _openOwnerFrame()
    _recordOwned(dispose)
    _leaveOwnerFrame(alone)
    const closed = _openOwnerFrame()
    _recordOwned(dispose)
    _closeOwnerFrame(closed)

    expect(_of).toEqual({ d: 0, l: [] })
    expect(dispose).not.toHaveBeenCalled()
  })
})

describe('_dropRun', () => {
  it('ends the effects and runs the cleanups of a run that nobody uses, without a read of its own', () => {
    const source = signal(0)
    const readAtTheEnd = signal(0)
    const inside = vi.fn()
    const outside = vi.fn()
    const ended = vi.fn(() => readAtTheEnd())

    const outer = effect(() => {
      outside()
      const run = { inner: null, cleanups: null }
      _captureRun(() => {
        effect(() => inside(source()))
        onCleanup(ended)
      }, run)
      _dropRun(run)
    })
    expect(ended).toHaveBeenCalledTimes(1)
    source.set(1)
    readAtTheEnd.set(1)

    expect(inside).toHaveBeenCalledTimes(1)
    expect(outside).toHaveBeenCalledTimes(1)
    outer.dispose()
  })

  it('takes a run that recorded nothing', () => {
    const run = { inner: null, cleanups: null }
    _captureRun(() => 1, run)

    expect(() => _dropRun(run)).not.toThrow()
  })
})

describe('the mark of flow control', () => {
  it('is on the error that got it, and on nothing else', () => {
    const redirect = new Error('redirect')
    _markFlowControl(redirect)

    expect(_isFlowControl(redirect)).toBe(true)
    for (const other of [new Error('redirect'), {}, null, undefined, 'redirect', 0]) {
      expect(_isFlowControl(other)).toBe(false)
    }
  })

  it('cannot come in as data', () => {
    expect(_isFlowControl(JSON.parse('{"pyreon.flow":true,"Symbol(pyreon.flow)":true}'))).toBe(false)
  })
})

describe('a scope that has ended', () => {
  it('tells the hook when an effect asks to belong to it', () => {
    const told = vi.fn()
    const scope = effectScope()
    scope.dispose()
    _setStoppedScopeAddHook(told)
    try {
      scope.runInScope(() => effect(() => {}))
    } finally {
      _setStoppedScopeAddHook(null)
    }

    expect(told).toHaveBeenCalledExactlyOnceWith(scope)
    scope.runInScope(() => effect(() => {}))
    expect(told).toHaveBeenCalledTimes(1)
  })
})
