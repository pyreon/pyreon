// Messages logged by streaming SSR (#5011): a `renderToStream` hook that threw
// (@pyreon/runtime-server `callStreamHook`) and a streamed head that could not
// be serialized (@pyreon/head `createStreamHead`, @pyreon/server stream mode).
// Each test feeds the exact text the source logs.
import { describe, expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

/** `callStreamHook` in packages/core/runtime-server/src/index.ts, for a hook name. */
const hookThrew = (name: string) =>
  `[Pyreon] renderToStream: options.${name} threw; the stream goes on without its output. Fix the hook so it returns a string.`

/** `createStreamHead` in packages/core/head/src/stream.ts. */
const HEAD_MESSAGE
  = '[Pyreon] useHead: the streamed head could not be serialized; it was left out. Fix the throwing input (often a titleTemplate function).'

/** `logServerError` in packages/core/server/src/handler.ts (`[Pyreon] ${what}:`). */
const SERVER_MESSAGE = '[Pyreon] useHead() could not be serialized for the streamed head; it was left out:'

describe('diagnose: streaming SSR head and hooks', () => {
  it('a renderToStream hook that threw, named in the diagnosis', () => {
    for (const name of ['shellPrefix', 'interleave']) {
      const d = diagnoseError(hookThrew(name))
      expect(d?.cause).toContain(`\`${name}\` hook passed to \`renderToStream\` threw`)
      expect(d?.fix).toContain('return a string on every call')
      expect(d?.fixCode).toContain(`${name}: () =>`)
    }
  })

  it('a streamed head that could not be serialized, from head and from the server', () => {
    for (const message of [HEAD_MESSAGE, SERVER_MESSAGE]) {
      const d = diagnoseError(message)
      expect(d?.cause, message).toContain("streamed page's head could not be serialized")
      expect(d?.fix).toContain('titleTemplate')
      expect(d?.fixCode).toContain('titleTemplate')
    }
  })

  it('does not match unrelated messages', () => {
    expect(diagnoseError('[Pyreon] renderToStream: the stream was aborted')).toBeNull()
    expect(diagnoseError('[Pyreon] useHead: could not find a HeadProvider')?.cause ?? '').not.toContain('streamed')
    expect(diagnoseError('TypeError: options.shellPrefix is not a function')?.cause ?? '').not.toContain('renderToStream')
  })
})
