import { lazy, Portal, Show } from '@pyreon/core'
import { signal } from '@pyreon/reactivity'

/**
 * Portals on a server-rendered page (#5434; `e2e/portal-page.shared.ts`): two
 * dialogs that are open on first load, one in `document.body` and one in an
 * element of this page whose own content can flip, and one that a click opens
 * inside an element whose own content still waits for its chunk.
 */
const Late = lazy(() => import('../components/PortalLateProbe'))

export default function PortalProbe() {
  const open = signal(true)
  const clicked = signal(false)
  const more = signal(false)

  return (
    <section data-testid="portal-page">
      <Show when={() => open()}>
        <Portal>
          <dialog open data-testid="body-dialog">
            <button type="button" data-testid="close" onClick={() => open.set(false)}>Close</button>
          </dialog>
        </Portal>
        <Portal target={() => document.getElementById('portal-slot')}>
          <p data-testid="slot-dialog">In the slot</p>
        </Portal>
      </Show>
      <button type="button" data-testid="open" onClick={() => clicked.set(true)}>Open</button>
      <button type="button" data-testid="flip" onClick={() => more.update((v) => !v)}>Flip</button>
      <Show when={() => clicked()}>
        <Portal target={() => document.getElementById('portal-late')}>
          <p data-testid="late-dialog">Opened by a click</p>
        </Portal>
      </Show>
      <div id="portal-slot"><b data-testid="slot-own">own content</b>{more() ? <i>more</i> : <i>less</i>}</div>
      <div id="portal-late"><Late /></div>
    </section>
  )
}
