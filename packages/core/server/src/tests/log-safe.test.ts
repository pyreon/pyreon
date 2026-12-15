import { _logSafe } from '../log-safe'

// Request text goes into a log line only as a `%s` argument through this:
// nothing in it can start a new line or forge an entry.
describe('_logSafe', () => {
  it('replaces C0, DEL, C1 and the Unicode line/paragraph separators', () => {
    expect(_logSafe('/a\n[INFO] x\r\u0000\u007f\u0085\u009f\u2028\u2029/b')).toBe('/a?[INFO] x???????/b')
  })

  it('leaves ordinary text, including non-ASCII letters, alone', () => {
    expect(_logSafe('/café?q=%c%o')).toBe('/café?q=%c%o')
  })
})
