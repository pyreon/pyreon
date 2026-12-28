// The dev warning `warnPlaced` in runtime-dom/src/child-ns.ts. Fed the exact text.
import { expect, it } from 'vitest'
import { diagnoseError } from '../diagnose'

it('diagnose: an element built in one namespace and inserted in another', () => {
  const d = diagnoseError(
    '[Pyreon] A compiled <a>, a tag HTML shares with SVG, is inserted under a parent that takes SVG children, but it was already built as HTML: the component that returns it was called before, somewhere else. It stays HTML. Use the component as JSX, or call it inside the element it belongs to. If you do that already, an older @pyreon/compiler made the library that has the element around it: build that library again.',
  )
  expect(d?.cause).toContain('built as HTML')
  expect(d?.cause).toContain('takes SVG children')
  expect(d?.fix).toContain('as JSX')
  expect(d?.fix).toContain('build that library again')
})
