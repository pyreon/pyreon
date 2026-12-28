// What `<Image>`, `<Video>` and `<Audio>` share on the web.

import type { AudioProps, VideoProps } from '../types/content'
import type { Bind } from './passthrough'

/**
 * The canonical `src` dispatch: a BARE name (no scheme, no slash) is a bundled asset on native (Assets.xcassets /
 * res/drawable) — on web the assets step puts the shared `assets/` directory under `/assets/`, so the same source resolves
 * here. URLs with a scheme and path-style sources pass through untouched.
 */
export const assetUrl = (src: string): string => (/^https?:\/\//.test(src) || src.includes('/') ? src : `/assets/${src}`)

/** `width` / `height` as CSS: a number is pixels (`200` → `200px`), a string passes through (`50%`, `10rem`). */
export function sizeStyle(props: { width?: number | string | undefined; height?: number | string | undefined }): Record<string, string> {
  const own: Record<string, string> = {}
  for (const name of ['width', 'height'] as const) {
    const value = props[name]
    if (value !== undefined) own[name] = typeof value === 'number' ? `${value}px` : value
  }

  return own
}

/** The attributes that play a sound or a video. */
export function playback(props: AudioProps | VideoProps, bind: Bind): Record<string, unknown> {
  const notify = (status: 'waiting' | 'playing' | 'paused') => () => props.onStatusChange?.(status)

  return {
    src: bind(() => assetUrl(props.src)),
    autoplay: bind(() => props.autoPlay ?? false),
    loop: bind(() => props.loop ?? false),
    muted: bind(() => props.muted ?? false),
    onPlaying: notify('playing'),
    onPause: notify('paused'),
    onWaiting: notify('waiting'),
  }
}
