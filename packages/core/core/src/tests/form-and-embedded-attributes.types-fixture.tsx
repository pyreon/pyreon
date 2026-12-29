/**
 * Type-only fixture for `form-and-embedded-attributes.types.test.ts`: the #4823
 * repro as JSX. Checked by `tsc --noEmit` (core's vitest config has no JSX
 * transform, so it is never imported by a test). Before the fix each of these
 * three expressions was a TS2322 error.
 */
import type {} from '../jsx-runtime'

export const disabled = (): boolean => true

// The #4823 repro, verbatim plus the reactive form.
export const a = (
  <fieldset disabled={true}>
    <input />
  </fieldset>
)

export const b = (
  <select>
    <optgroup label="x" disabled={true}>
      <option>1</option>
    </optgroup>
  </select>
)

export const c = (
  <fieldset form="f" name="n" disabled={disabled}>
    <input />
  </fieldset>
)

// A folder picker, and the events that belong to one tag.
export const folder = (
  <dialog onCancel={(e) => e.currentTarget.close()}>
    <input type="file" webkitdirectory multiple onCancel={(e) => e.currentTarget.files} />
  </dialog>
)

export const ownEvents = (
  <form onFormData={(e) => e.formData.set('sent', 'now')} onAnimationCancel={(e) => e.animationName}>
    <video onEnterPictureInPicture={(e) => e.pictureInPictureWindow.width} onLeavePictureInPicture={() => {}}>
      <track kind="captions" onCueChange={(e) => e.currentTarget.track} />
    </video>
    <canvas onContextLost={(e) => e.preventDefault()} onContextRestored={(e) => e.currentTarget.getContext('2d')} />
    <slot onSlotChange={(e) => e.currentTarget.assignedElements()} />
    <div hidden="until-found" onBeforeMatch={(e) => e.currentTarget.hidden} />
  </form>
)

// @ts-expect-error a folder picker is on or off
export const folderByName = <input type="file" webkitdirectory="photos" />

// @ts-expect-error only the input knows that its picker was closed
export const cancelOfButton = <button onCancel={() => {}} />
