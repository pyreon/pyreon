---
'@pyreon/core': patch
---

TypeScript accepts code that already worked at run time:

- `mergeProps(defaults, props)` when `props` is an `interface`, or has props that are not in the defaults. The result has the props of all sources, and a prop with a default is not `undefined` in it. `mergeProps<TagProps>(defaults, props)` takes defaults for some of the props.
- `lazy(() => import('./charts').then((m) => ({ default: m.Chart })))`, and the lazy component keeps the props of `Chart`.
- `<div ref={box.set}>` with `box = signal<HTMLDivElement | null>(null)`: `ref` and the events of every HTML tag have the class of that element.
- `<input type="file" webkitdirectory>`, which lets the user pick a folder, and `onCancel` of an `<input>`, for a file picker that was closed.
- The events of single tags: `onFormData` of a form, `onSlotChange`, `onCueChange`, `onContextLost` and `onContextRestored` of a canvas, `onEnterPictureInPicture` and `onLeavePictureInPicture` of a video, `onEncrypted` and `onWaitingForKey` of a video or an audio. `onAnimationCancel` and `onBeforeMatch` are on every tag.
