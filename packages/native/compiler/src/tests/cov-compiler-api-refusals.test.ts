// Coverage: the public compiler API's refusals (compiler.ts) and the compile-verdict cache's transient-failure rule
// (validate-cache.ts), each asserted on the exact error or verdict:
//
//   - `discovered` that is not an array is refused by name;
//   - a plugin pass that throws a NON-Error value is reported with that value as text;
//   - a plugin pass that returns a FUNCTION with a `then` (a thenable that is not an object) is refused as async;
//   - a compiler process killed by a signal, or one that never started (an errno `code`), is transient: never a
//     cached verdict about the source.
import { describe, expect, it } from 'vitest'
import { createCompiler } from '../compiler'
import { isTransientProcessFailure } from '../validate-cache'

const SRC = `import { Text } from '@pyreon/primitives'
export function App() { return <Text>hi</Text> }`

describe('createCompiler refusals', () => {
  it('`discovered` must be an array', () => {
    expect(() => createCompiler({ discovered: 'nope' as never })).toThrow('[Pyreon] Native compiler discovered plugins must be an array.')
  })

  it('a pass that throws a non-Error value is reported with it as text', () => {
    const compiler = createCompiler({
      plugins: [
        {
          name: 'thrower',
          apiVersion: 2,
          transformIR() {
            throw 'plain string'
          },
        },
      ],
    })
    expect(() => compiler.transform(SRC, { target: 'swift', filename: 'App.tsx' })).toThrow(
      '[Pyreon] Native compiler plugin "thrower" failed in transformIR: plain string',
    )
  })

  it('a pass that returns a thenable FUNCTION is refused as asynchronous', () => {
    const thenable = Object.assign(() => {}, { then: () => {} })
    const compiler = createCompiler({
      plugins: [{ name: 'async-ish', apiVersion: 2, transformIR: () => thenable as never }],
    })
    expect(() => compiler.transform(SRC, { target: 'kotlin', filename: 'App.tsx' })).toThrow(
      'Native compiler hooks are synchronous. Load asynchronous resources before creating the compiler.',
    )
  })
})

describe('isTransientProcessFailure', () => {
  it('a signal kill or a process that never started is transient; a plain non-zero exit is a verdict', () => {
    expect(isTransientProcessFailure({ status: 1, signal: 'SIGKILL' })).toBe(true)
    expect(isTransientProcessFailure({ status: 1, signal: null, code: 'ENOENT' })).toBe(true)
    expect(isTransientProcessFailure({ status: 1, signal: null, message: 'error: expected expression' })).toBe(false)
  })
})
