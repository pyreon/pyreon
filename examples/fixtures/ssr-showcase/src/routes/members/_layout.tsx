/**
 * A folder gate in the form the docs show: a visitor without a session is sent
 * to `/about?next=<page>`. On a CLIENT navigation the gate answers the page's
 * data request; the router must land on `/about?next=…` without a reload, with
 * `next` naming the page (never `/_pyreon/data`).
 *
 * A layout is part of every page's route table, so the dev server sends this
 * file to the browser on every page. The gate and its import must not be in it.
 */
import { RouterView } from '@pyreon/router'
import { requireUser } from '@pyreon/zero/session'

export const middleware = requireUser({ redirectTo: '/about' })

export function layout() {
  return (
    <section data-testid="members-layout">
      <RouterView />
    </section>
  )
}
