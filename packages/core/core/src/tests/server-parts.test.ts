import { _countServerPart, _serverParts } from '../internal'

describe('the parts of the page of a server that wait for their code', () => {
  afterEach(() => {
    _serverParts.waiting = 0
    _serverParts.done = undefined
  })

  test('`done` runs once, when the last one is taken over', () => {
    const done = vi.fn()
    _countServerPart(1)
    _countServerPart(1)
    _serverParts.done = done
    _countServerPart(-1)
    expect(done).not.toHaveBeenCalled()
    _countServerPart(-1)
    expect(done).toHaveBeenCalledTimes(1)
    _countServerPart(1)
    _countServerPart(-1)
    expect(done).toHaveBeenCalledTimes(1)
  })

  test('without a head there is nothing to run', () => {
    _countServerPart(1)
    _countServerPart(-1)
    expect(_serverParts).toEqual({ waiting: 0, done: undefined })
  })
})
