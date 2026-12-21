// @ts-nocheck — compiled by the real compiler in the browser config.
import { Show } from '@pyreon/core'

/**
 * Tags HTML shares with SVG (`a`, `title`, `script`, `style`, `font`), #5285.
 * The root tag alone cannot tell the namespace a component builds.
 */

/** An SVG tooltip: rooted at `<title>`, used inside `<circle>`. */
export function Tip(props: { text: string }) {
  return <title data-testid="tip">{props.text}</title>
}

export function Dot() {
  return (
    <svg data-testid="dot">
      <circle cx="5" cy="5" r="4">
        <Tip text="hello" />
      </circle>
    </svg>
  )
}

/** A text-only link: its content does not tell the namespace either. */
export function TextLink() {
  return (
    <a href="#t" data-testid="text-link">
      link
    </a>
  )
}

export function SvgTextLink() {
  return (
    <svg>
      <TextLink />
    </svg>
  )
}

export function HtmlTextLink() {
  return (
    <p>
      <TextLink />
    </p>
  )
}

/** A link whose content is SVG: it is SVG content wherever it is used. */
export function SvgContentLink() {
  return (
    <a href="#s" data-testid="svg-content-link">
      <text>t</text>
    </a>
  )
}

export function SvgContent() {
  return (
    <svg>
      <SvgContentLink />
    </svg>
  )
}

/** A link whose content is HTML. */
export function HtmlContentLink() {
  return (
    <a href="#h" data-testid="html-content-link">
      <span>s</span>
    </a>
  )
}

/** One template: an HTML breakout tag under an SVG `<a>` (#5296 recheck). */
export function NestedBreakout() {
  return (
    <svg data-testid="nb-svg">
      <a href="#n" data-testid="nb-a">
        <span data-testid="nb-span">x</span>
      </a>
    </svg>
  )
}

/** A shared-tag root built as a component child under `<svg>`. */
export function ShowLink(props: { on: () => boolean }) {
  return (
    <svg>
      <Show when={props.on}>
        <a href="#w" data-testid="show-link">
          x
        </a>
      </Show>
    </svg>
  )
}

/** The same in a hole under an HTML element: stays HTML. */
export function HoleLink(props: { on: () => boolean }) {
  return <div>{props.on() && <a href="#o" data-testid="hole-link">x</a>}</div>
}
