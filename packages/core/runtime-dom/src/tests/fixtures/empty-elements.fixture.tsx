/**
 * Compiled by the REAL Pyreon transform (see `../compiled-fixtures-plugin.ts`) for
 * `hydrate-empty-element.browser.test.tsx`: elements without children, one component each.
 */
export interface Given {
  fill: (el: Element | null) => void
}

export const Div = () => <main><div id="box"></div><b>z</b></main>
export const Iframe = () => <main><iframe id="box" title="t"></iframe><b>z</b></main>
export const Template = () => <main><template id="box"></template><b>z</b></main>
export const Select = () => <main><select id="box"></select><b>z</b></main>
export const Custom = () => <main><x-fills-itself id="box"></x-fills-itself><b>z</b></main>
export const Editable = () => <main><div id="box" contenteditable="true"></div><b>z</b></main>
export const PlainText = () => <main><div id="box" contenteditable="plaintext-only"></div><b>z</b></main>
export const InEditable = () => <main><div id="box" contenteditable="true"><p style="min-height: 1em"></p></div><b>z</b></main>
export const Ref = (props: Given) => <main><div id="box" ref={props.fill}></div><b>z</b></main>
export const Kept = () => <main><div id="box" dangerouslySetInnerHTML={{ __html: '' }}></div><b>z</b></main>
