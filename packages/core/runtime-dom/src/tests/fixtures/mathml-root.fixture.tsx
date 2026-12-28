// @ts-nocheck — the JSX runtime does not type MathML elements
/**
 * Compiled by the REAL Pyreon transform (see `../compiled-fixtures-plugin.ts`) for
 * `tpl-mathml-root.browser.test.tsx`: components whose ROOT is a bare MathML
 * element, and the places such a component is mounted from (#5279).
 */
import { ErrorBoundary, For, lazy, Show, Suspense } from '@pyreon/core'

/** Rooted at a token element (a text integration point). */
export function FallbackMi() {
  return <mi data-testid="mi">y</mi>
}

/** Rooted at a container with MathML descendants. */
export function Sum() {
  return (
    <mrow data-testid="sum">
      <mi>x</mi>
      <mo>+</mo>
      <mn>1</mn>
    </mrow>
  )
}

/** `<mtext>` is a text integration point: its `<b>` child is HTML. */
export function Label() {
  return (
    <mtext data-testid="label">
      <b>bold</b>
    </mtext>
  )
}

/** An HTML-encoded `annotation-xml` is an HTML integration point. */
export function Annotated() {
  return (
    <semantics data-testid="semantics">
      <mi>x</mi>
      <annotation-xml encoding="text/html">
        <span>x</span>
      </annotation-xml>
    </semantics>
  )
}

/** A `<math>` root is MathML without any help (the parser opens it). */
export function Formula() {
  return (
    <math>
      <mrow>
        <FallbackMi />
        <Sum />
      </mrow>
    </math>
  )
}

/**
 * Keyed `.map()` rows rooted at `<mi>`: the re-mountable item path (flag 1 +
 * the key, so `_tplNs(…, 5, n)`). The hole sits under an HTML element: one whose
 * JSX ancestry shows MathML is foreign content and stays on the h() path, so it
 * would never reach the item.
 */
export function Vars(props: { names: () => string[] }) {
  return <div class="vars">{props.names().map((n) => <mi key={n}>{n}</mi>)}</div>
}

/**
 * A conditional child whose arm is a static `<mi>`: `_cond` bakes a static arm
 * into a flagless template string, so a MathML root must not be baked.
 */
export function CondMi(props: { on: () => boolean }) {
  return <div class="cond">{props.on() ? <mi data-testid="cond-mi">a</mi> : null}</div>
}

/**
 * A hole under a MathML-only root: in MathML content an `<a>` is a MathML
 * element, which only its parent can tell, so the hole stays on the h() path.
 */
function LinkRow(props: { on: () => boolean }) {
  return <mrow data-testid="link-row">{props.on() && <a href="#x">x</a>}</mrow>
}

export function MathLink(props: { on: () => boolean }) {
  return (
    <math>
      <LinkRow on={props.on} />
    </math>
  )
}

/** `<For>` rows rooted at `<mi>`. */
export function ForVars(props: { names: () => string[] }) {
  return (
    <math>
      <For each={props.names} by={(n) => n}>
        {(n) => <mi>{n}</mi>}
      </For>
    </math>
  )
}

/** A `<Show>` that re-shows a MathML-rooted component. */
export function Toggle(props: { on: () => boolean }) {
  return (
    <math>
      <Show when={props.on}>
        <Sum />
      </Show>
    </math>
  )
}

function Throws(): never {
  throw new Error('boom')
}

/** The shape the edge-runtimes e2e hit: an ErrorBoundary fallback rooted at `<mi>`. */
export function Guarded() {
  return (
    <math>
      <mrow>
        <ErrorBoundary fallback={() => <FallbackMi />}>
          <Throws />
        </ErrorBoundary>
      </mrow>
    </math>
  )
}

const NeverLoads = lazy(() => new Promise(() => {}))

/** A Suspense fallback rooted at `<mi>`, shown while a lazy child loads. */
export function Pending() {
  return (
    <math>
      <Suspense fallback={() => <FallbackMi />}>
        <NeverLoads />
      </Suspense>
    </math>
  )
}

/**
 * Tags HTML shares with SVG: a component rooted at `<a>` that its caller puts
 * inside `<svg>`. The root tag alone cannot tell the namespace.
 */
export function SvgLink() {
  return (
    <a href="#x" data-testid="svg-a">
      <text>link</text>
    </a>
  )
}

export function Chart() {
  return (
    <svg>
      <SvgLink />
    </svg>
  )
}

/**
 * An `<annotation-xml>` root whose `encoding` is an expression. A template
 * string carries no encoding, so the parser would move the `<span>` out of it
 * (#5296 review); the compiler keeps it on the h() path, which reads the value.
 */
export function AnnotationDyn(props: { enc: () => string }) {
  return (
    <annotation-xml encoding={props.enc()} data-testid="axd">
      <span data-testid="axd-span">x</span>
    </annotation-xml>
  )
}

/** An HTML element that ends foreign content, under a MathML root (invalid). */
export function RowDiv() {
  return (
    <mrow data-testid="row-div">
      <mi>a</mi>
      <div data-testid="row-div-div">d</div>
    </mrow>
  )
}

/** The same under an SVG root. */
export function GroupP() {
  return (
    <g data-testid="g-p">
      <p data-testid="g-p-p">p</p>
    </g>
  )
}

/** The same inside a whole `<math>` tree. */
export function MathSpan() {
  return (
    <math>
      <mrow data-testid="math-span">
        <span data-testid="math-span-span">s</span>
      </mrow>
    </math>
  )
}
