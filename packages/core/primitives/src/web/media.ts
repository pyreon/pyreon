// What `<Image>`, `<Video>` and `<Audio>` share on the web.

import type { AudioProps, VideoProps } from '../types/content'
import type { Bind } from './passthrough'

type Playback = Pick<AudioProps & VideoProps, 'src' | 'autoPlay' | 'loop' | 'muted' | 'onStatusChange'>

/**
 * The canonical `src` dispatch: a BARE name (no scheme, no slash) is a bundled asset on native (Assets.xcassets /
 * res/drawable) — on web the assets step puts the shared `assets/` directory under `/assets/`, so the same source resolves
 * here. URLs with a scheme and path-style sources pass through untouched. No source yet (`src={photo() ?? ''}`):
 * no attribute, so the browser asks for nothing.
 */
export const assetUrl = (src: string | undefined): string | undefined => {
  if (!src) return undefined

  return /^https?:\/\//.test(src) || src.includes('/') ? src : `/assets/${src}`
}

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
export function playback(props: Playback, bind: Bind<Playback>): Record<string, unknown> {
  const notify = (status: 'waiting' | 'playing' | 'paused') => () => props.onStatusChange?.(status)

  return {
    src: bind('src', assetUrl),
    autoplay: bind('autoPlay', (on) => on ?? false),
    loop: bind('loop', (on) => on ?? false),
    muted: bind('muted', (on) => on ?? false),
    onPlaying: notify('playing'),
    onPause: notify('paused'),
    onWaiting: notify('waiting'),
  }
}
