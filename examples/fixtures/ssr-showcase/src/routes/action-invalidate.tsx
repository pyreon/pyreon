/**
 * `ctx.invalidate` probe. Two queries that never get stale by themselves; the
 * action writes a note and names the first one, so the browser fetches that
 * one again and leaves the other. Driven by `e2e/ssr-node.spec.ts`.
 *
 * The lists are lazy because the server entry holds every route with an
 * `action`: imported here, `@tanstack/query-core` would be a dependency of the
 * entry itself, and `base-real-build.test.ts` runs that entry from a folder
 * without `node_modules`.
 */
import { lazy, Suspense } from '@pyreon/core'
import { defineAction, Form } from '@pyreon/zero/actions'
import { addNote } from '../server/notes'

const NoteLists = lazy(() => import('../components/NoteLists'))

export const action = defineAction((ctx) => {
  addNote(String(ctx.formData?.get('text') ?? ''))
  ctx.invalidate(['notes'])
})

export default function ActionInvalidatePage() {
  return (
    <div>
      <Suspense fallback={<p>loading the lists</p>}>
        <NoteLists />
      </Suspense>
      <Form action={action}>
        <input name="text" data-testid="note-input" />
        <button type="submit" data-testid="add-note">Add</button>
      </Form>
    </div>
  )
}
