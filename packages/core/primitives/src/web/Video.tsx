// Web implementation of `<Video>` — video playback.

import type { VNode } from '@pyreon/core'
import type { VideoProps } from '../types/content'
import { playback, sizeStyle } from './media'
import { draw } from './passthrough'

/**
 * `<Video>` — video playback. `src` required.
 *
 * Compiles to:
 * - Web (this impl): `<video src … playsinline>` with the status events
 *   mapped onto `onStatusChange` (`playing` → 'playing', `pause` →
 *   'paused', `waiting` → 'waiting').
 * - iOS (via PMTC): `PyreonVideoPlayer(url:)` — AVKit `VideoPlayer`.
 * - Android (via PMTC): `PyreonVideoPlayer(url = …)` — Media3 ExoPlayer.
 *
 * Same src dispatch as `<Image>`: a bare name is a bundled asset
 * (`/assets/` on web); scheme'd URLs and path-style srcs pass through.
 * `playsinline` is always set — inline playback is the cross-platform
 * baseline, and iOS Safari fullscreens without it.
 */
export const Video = (props: VideoProps): VNode =>
  draw('video', props, {
    style: () => sizeStyle(props),
    attrs: (bind) => ({ ...playback(props, bind), controls: bind('controls', (on) => on ?? true), playsinline: true }),
  })
