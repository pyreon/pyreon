/** Type-only fixture, checked by `tsc --noEmit`: what the two render functions of `Overlay` get. */
import { Overlay } from '..'

export const modal = (
  <Overlay
    type="modal"
    trigger={(t) => (
      <button
        type="button"
        ref={t.ref}
        aria-expanded={t['aria-expanded']}
        aria-haspopup={t['aria-haspopup']}
        aria-describedby={t['aria-describedby']}
      >
        Open
      </button>
    )}
  >
    {(c) => (
      <div ref={c.ref} role={c.role} id={c.id} aria-modal={c['aria-modal']}>
        text
      </div>
    )}
  </Overlay>
)

export const wrong = (
  // @ts-expect-error the trigger gets no `aria-controls`
  <Overlay type="modal" trigger={(t) => <button type="button" aria-controls={t['aria-controls']} />}>text</Overlay>
)

// @ts-expect-error the content gets no `aria-expanded`
export const wrongContent = <Overlay type="modal" trigger="Open">{(c) => <div aria-expanded={c['aria-expanded']} />}</Overlay>
