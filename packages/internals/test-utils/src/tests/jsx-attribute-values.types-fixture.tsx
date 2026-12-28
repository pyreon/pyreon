/** @jsxImportSource @pyreon/core */
import type { PyreonHTMLAttributes } from '@pyreon/core'

/**
 * What JSX accepts and refuses, as a user writes it. `tsc --noEmit` is the
 * check: a line that stops failing makes its `@ts-expect-error` an error.
 */

export const valid = () => (
  <div hidden="until-found" autocapitalize="none" spellcheck={false}>
    <div popover="hint" translate="no" />
    <div popover />
    <dialog closedby="any">
      <form method="dialog">
        <input tabindex={0} readonly colorspace="display-p3" />
      </form>
    </dialog>
    <link rel="preconnect" href="https://example.com" crossorigin="" />
  </div>
)

// One wrong value per kind.
// @ts-expect-error a word that is not a keyword of the attribute
export const keyword = () => <div popover="custom" />
// @ts-expect-error a word on an attribute that takes true, false or a keyword
export const booleanOrKeyword = () => <div hidden="soon" />
// @ts-expect-error a word on an attribute that takes "true" and "false"
export const trueFalse = () => <div draggable="yes" />
// @ts-expect-error a string on a boolean attribute
export const booleanAttribute = () => <input disabled="disabled" />
// @ts-expect-error text on an attribute that takes a number
export const number = () => <input maxlength="ten" />
// @ts-expect-error a keyword that belongs to another element
export const otherElement = () => <button type="text" />

// @ts-expect-error a select has no default of its own: its options have
export const selectDefault = () => <select defaultValue="b" />

// A custom element defines its own attributes, properties and events.
export const customElement = () => (
  <my-chart kind="bar" loading="soon" data={[1, 2]} compact popover="auto" onSelectBar={(event) => event.detail.index} />
)

// A ref takes the class of the element.
declare class MyChart extends HTMLElement {
  redraw(): void
}

export const customElementRef = () => <my-chart ref={(element: MyChart | null) => element?.redraw()} />
// @ts-expect-error a global attribute keeps its type on a custom element
export const customElementGlobal = () => <my-chart popover="custom" />
// @ts-expect-error a tag that is misspelt is not a custom element
export const misspeltTag = () => <buton kind="bar" />

// An app can declare its custom element, and then its attributes are checked.
interface DeclaredChart extends PyreonHTMLAttributes<MyChart> {
  kind: 'bar' | 'line'
  onPick?: (event: CustomEvent<number>) => void
}

declare global {
  namespace JSX {
    interface IntrinsicElements {
      'declared-chart': DeclaredChart
    }
  }
}

export const declared = () => <declared-chart kind="bar" class="wide" onPick={(event) => event.detail.toFixed()} />
// @ts-expect-error a wrong value on a declared custom element
export const declaredWrong = () => <declared-chart kind="pie" />
