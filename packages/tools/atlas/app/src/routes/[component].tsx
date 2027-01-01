import { nativeCompat } from '@pyreon/core'

/**
 * `/<component>/` — a component's own URL. The workbench reads the selection
 * from the path itself (see `_layout.tsx`); `atlas build` writes one page per
 * catalog id through `ssg.paths`.
 */
export default /* @__PURE__ */ nativeCompat(() => null)
