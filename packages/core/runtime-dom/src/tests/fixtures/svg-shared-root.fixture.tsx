// @ts-nocheck — compiled by the real compiler in the browser config.
import { For, Show } from '@pyreon/core'

/**
 * Tags HTML shares with SVG (`a`, `title`, `script`, `style`, `font`), #5285.
 * The root tag alone cannot tell the namespace a component builds, so
 * the template is placed at insertion, in its real parent's namespace.
 *
 * `tpl-svg-shared-root-ssr.test.tsx` renders every exported component here
 * with `renderToString` and locks the strings in `svg-shared-root.ssr.ts`,
 * which the browser test hydrates over.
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

/** loom's graph node: `<title>` under an h()-built `<g>` (a spread keeps `<g>` on h()). */
export function GTitle(props: { t: string }) {
  return (
    <svg>
      <g {...{ 'data-g': '1' }}>
        <title data-testid="g-title">{props.t}</title>
      </g>
    </svg>
  )
}

/** zero's Link shape: a text-only `<a>` root, used under SVG and HTML. */
export function Link(props: { id: string; label: string }) {
  return (
    <a href="#l" data-testid={props.id}>
      {props.label}
    </a>
  )
}

/** The SAME component under `<svg>` and under `<p>`: one string, two namespaces. */
export function LinkBoth() {
  return (
    <div>
      <svg>
        <Link id="l-svg" label="s" />
      </svg>
      <p>
        <Link id="l-html" label="h" />
      </p>
    </div>
  )
}

/** An `<a>` root whose content is SVG: placed, so HTML under an HTML parent. */
export function TextLink(props: { id: string }) {
  return (
    <a href="#t" data-testid={props.id}>
      <text>t</text>
    </a>
  )
}

export function TextLinkBoth() {
  return (
    <div>
      <svg>
        <TextLink id="tl-svg" />
      </svg>
      <TextLink id="tl-html" />
    </div>
  )
}

/** A link whose content is HTML: it cannot be SVG content, so it is HTML. */
export function HtmlContentLink() {
  return (
    <a href="#h" data-testid="html-content-link">
      <span>s</span>
    </a>
  )
}

/** An icon component that renders its children inside `<svg>`. */
export function Icon(props: { children?: unknown }) {
  return <svg viewBox="0 0 1 1">{props.children}</svg>
}

/** A `<title>` passed to `Icon` lands in SVG (the review's first repro). */
export function IconButton() {
  return (
    <button>
      <Icon>
        <title data-testid="ib-title">Close</title>
        <path d="M0 0" />
      </Icon>
    </button>
  )
}

/** A `<title>` handed over as a prop, in a function: it is built inside the `<svg>`. */
function TitledIcon(props: { title: unknown }) {
  return <svg>{props.title}</svg>
}

export function TitleProp(props: { t: string }) {
  return <TitledIcon title={() => <title data-testid="tp-title">{props.t}</title>} />
}

/** An `<a>` passed to `Icon` under a `<div>` lands in SVG too. */
export function IconLink() {
  return (
    <div>
      <Icon>
        <a href="#i" data-testid="il-a">
          <text>t</text>
        </a>
      </Icon>
    </div>
  )
}

/** A component that renders its children inside `<g>`. */
export function Group(props: { children?: unknown }) {
  return <g>{props.children}</g>
}

/** A link in `Group`: on 0.59.0 it was an HTML element in the `<g>`, 0 by 0 and not painted. */
export function GroupLink() {
  return (
    <svg>
      <Group>
        <a href="#g" data-testid="group-a">
          <text>link</text>
        </a>
      </Group>
    </svg>
  )
}

/** The same link in a `<Show>`. */
export function ShowLink() {
  return (
    <svg>
      <Show when={() => true}>
        <a href="#s" data-testid="show-a">
          <text>link</text>
        </a>
      </Show>
    </svg>
  )
}

/** A component that renders its children inside `<foreignObject>`. */
export function FO(props: { children?: unknown }) {
  return (
    <foreignObject width="10" height="10">
      {props.children}
    </foreignObject>
  )
}

/** Under `<svg>`, but in a `<foreignObject>` the component renders: HTML. */
export function FOLink() {
  return (
    <svg>
      <FO>
        <a href="#f" data-testid="fo-a">
          x
        </a>
      </FO>
    </svg>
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

/** Keyed rows rooted at `<a>`, under `<svg>` and under `<ul>`. */
export function Rows(props: { rows: () => string[] }) {
  return (
    <div>
      <svg>
        <For each={props.rows} by={(r) => r}>
          {(r) => (
            <a href="#r" data-testid="row-svg">
              {r}
            </a>
          )}
        </For>
      </svg>
      <ul>
        <For each={props.rows} by={(r) => r}>
          {(r) => (
            <a href="#r" data-testid="row-html">
              {r}
            </a>
          )}
        </For>
      </ul>
    </div>
  )
}

/** Keyed `.map()` rows rooted at `<a>`, directly under `<svg>` and through a component under `<g>`. */
export function KeyedRows(props: { rows: () => string[] }) {
  return (
    <svg>
      {() =>
        props.rows().map((r) => (
          <a key={r} href="#k" data-testid="krow">
            {r}
          </a>
        ))
      }
      <Group>
        {() =>
          props.rows().map((r) => (
            <a key={r} href="#k" data-testid="krow-group">
              {r}
            </a>
          ))
        }
      </Group>
    </svg>
  )
}

/** `<font color>` ends SVG content in the HTML parser, `<font>` does not. */
export function ColorFont() {
  return (
    <font color="red" data-testid="font-color">
      x
    </font>
  )
}

export function FontInSvg() {
  return (
    <svg>
      <ColorFont />
    </svg>
  )
}

/** `Rows` with roots that are never placed (`<g>`, `<li>`): the fast-path baseline. */
export function PlainRows(props: { rows: () => string[] }) {
  return (
    <div>
      <svg>
        <For each={props.rows} by={(r) => r}>
          {(r) => <g data-testid="prow-svg">{r}</g>}
        </For>
      </svg>
      <ul>
        <For each={props.rows} by={(r) => r}>
          {(r) => <li data-testid="prow-html">{r}</li>}
        </For>
      </ul>
    </div>
  )
}

/** `<Show>` children rooted at `<a>` / `<title>`, under `<svg>` and `<p>`. */
export function Shows(props: { on: () => boolean }) {
  return (
    <div>
      <svg>
        <Show when={props.on}>
          <title data-testid="show-svg">t</title>
        </Show>
      </svg>
      <p>
        <Show when={props.on}>
          <a href="#s" data-testid="show-html">
            x
          </a>
        </Show>
      </p>
    </div>
  )
}

/** A shared-tag root in a hole under an HTML element. */
export function HoleLink(props: { on: () => boolean }) {
  return <div>{props.on() && <a href="#o" data-testid="hole-link">x</a>}</div>
}
