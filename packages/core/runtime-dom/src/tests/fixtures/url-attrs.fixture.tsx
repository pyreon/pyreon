// @ts-nocheck — the table's values are not the types these attributes declare.
/**
 * One element per URL attribute, compiled by the real transform for
 * `url-guard.browser.test.tsx` (client) and `url-guard.test.ts` (server), so
 * the same source meets the same table on both sides.
 */
export const COMPILED_SITES = {
  'a href': (props) => <a href={props.v()}>x</a>,
  'iframe src': (props) => <iframe src={props.v()} />,
  'form action': (props) => <form action={props.v()} />,
  'button formaction': (props) => <button formaction={props.v()}>x</button>,
  'button formAction': (props) => <button formAction={props.v()}>x</button>,
  'object data': (props) => <object data={props.v()} />,
  'blockquote cite': (props) => <blockquote cite={props.v()}>x</blockquote>,
  'svg a xlink:href': (props) => <svg><a xlink:href={props.v()}>x</a></svg>,
  'svg a href': (props) => <svg><a href={props.v()}>x</a></svg>,
}

/** Constants in the source, which the compiler may bake into the markup. */
export const Literals = () => (
  <div>
    <a id="script" href="javascript:void 0">x</a>
    <a id="expression" href={'javascript:void 0'}>x</a>
    <a id="legacy" href="vbscript:x">x</a>
    <a id="template" href={`JavaScript:void 0`}>x</a>
    <a id="entity" href="java&#115;cript:void 0">x</a>
    <iframe id="document" src="data:text/html,x" />
    <img id="picture" src="data:image/png;base64,AAAA" />
    <a id="path" href="/ok">x</a>
    <a id="query" href="/ok?a=1&amp;b=javascript:">x</a>
    <a id="absolute" href="https://a.test/x">x</a>
    <button id="handler" onclick="void 0">x</button>
    <button id="upperHandler" ONCLICK={'void 0'}>x</button>
  </div>
)

/** The `href`, `src` or `onclick` each `Literals` element ends up with. */
export const LITERALS_WRITTEN = {
  script: null,
  expression: null,
  legacy: null,
  template: null,
  entity: null,
  document: null,
  picture: 'data:image/png;base64,AAAA',
  path: '/ok',
  query: '/ok?a=1&b=javascript:',
  absolute: 'https://a.test/x',
  handler: null,
  upperHandler: null,
}
