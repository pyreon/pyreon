// Web implementation of `<Image>` — bitmap image.

import type { VNode } from '@pyreon/core'
import type { ImageProps } from '../types/content'
import { assetUrl, sizeStyle } from './media'
import { draw } from './passthrough'

/**
 * `<Image>` — bitmap image. `src` + `alt` are required (alt is
 * non-optional by design — every image needs alt text for screen
 * readers, even if `alt=""` for decorative images).
 *
 * Compiles to:
 * - Web (this impl): `<img src alt style="object-fit:...">`
 * - iOS (via PMTC): `Image(...)` / `AsyncImage(url:)` for remote
 * - Android (via PMTC): `AsyncImage(model = ...)` (Coil)
 *
 * `fit` (default `cover`) maps to CSS `object-fit`. `width`/`height`
 * accept a number (px) or a CSS string. No children (void element).
 */
export const Image = (props: ImageProps): VNode =>
  draw('img', props, {
    style: () => ({ 'object-fit': props.fit ?? 'cover', ...sizeStyle(props) }),
    attrs: (bind) => ({ src: bind(() => assetUrl(props.src)), alt: bind(() => props.alt) }),
  })
