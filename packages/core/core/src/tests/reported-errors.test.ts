import { _logFailure, _noteReported } from '../reported-errors'

const REPORTED: unique symbol = Symbol.for('pyreon.reportedErrors') as never
const isNoted = (error: object): boolean => (globalThis as { [REPORTED]?: WeakSet<object> })[REPORTED]?.has(error) === true

describe('the errors of a request that somebody has', () => {
  it('_logFailure writes the line and notes the error, which comes last', () => {
    const written = vi.spyOn(console, 'error').mockImplementation(() => {})
    const error = new Error('failed')
    const about = { path: '/' }
    _logFailure('[Pyreon] %s failed:', about, error)
    expect(written.mock.calls).toEqual([['[Pyreon] %s failed:', about, error]])
    expect([isNoted(error), isNoted(about)]).toEqual([true, false])
    written.mockRestore()
  })

  it('a thrown value that is no object cannot be noted, and does no harm', () => {
    for (const value of ['text', 7, null, undefined]) expect(() => _noteReported(value)).not.toThrow()
  })
})
