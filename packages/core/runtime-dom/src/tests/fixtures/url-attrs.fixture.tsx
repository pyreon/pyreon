// @ts-nocheck — the table's values are not the types these attributes declare.
/* oxlint-disable jsx-a11y/alt-text, jsx-a11y/anchor-is-valid, jsx-a11y/iframe-has-title -- one URL attribute per element is what the table tests; nobody reads this markup */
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

/** The elements of `SPELLING_SITES`, in a template with every spelling that a template can hold. */
export const COMPILED_SPELLINGS = {
  'svg a': ({ v }) => <svg><a HREF={v()} xlink:HREF={v()} formAction={v()} xlinkHref={v()} onLoad={() => v()}>x</a></svg>,
  'svg image': ({ v }) => <svg><image HREF={v()} xlink:HREF={v()} formAction={v()} xlinkHref={v()} onLoad={() => v()} /></svg>,
  'svg use': ({ v }) => <svg><use HREF={v()} xlink:HREF={v()} formAction={v()} xlinkHref={v()} onLoad={() => v()} /></svg>,
  'svg animate': ({ v }) => <svg><animate HREF={v()} xlink:HREF={v()} formAction={v()} xlinkHref={v()} onLoad={() => v()} /></svg>,
  a: ({ v }) => <div><a HREF={v()} xlink:HREF={v()} formAction={v()} xlinkHref={v()} onLoad={() => v()}>x</a></div>,
  button: ({ v }) => <div><button HREF={v()} xlink:HREF={v()} formAction={v()} xlinkHref={v()} onLoad={() => v()}>x</button></div>,
}

/** Constants in the source, which the compiler may bake into the markup. One component each: a constant that keeps its element out of a template keeps the whole tree out. */
export const LITERALS = {
  script: () => <div><a href="javascript:void 0">x</a></div>,
  expression: () => <div><a href={'javascript:void 0'}>x</a></div>,
  legacy: () => <div><a href="vbscript:x">x</a></div>,
  template: () => <div><a href={`JavaScript:void 0`}>x</a></div>,
  entity: () => <div><a href="java&#115;cript:void 0">x</a></div>,
  document: () => <div><iframe src="data:text/html,x" /></div>,
  picture: () => <div><img src="data:image/png;base64,AAAA" /></div>,
  drawing: () => <div><img src="data:image/svg+xml,&lt;svg xmlns=&quot;http://www.w3.org/2000/svg&quot;/&gt;" /></div>,
  drawingExpression: () => <div><img src={'data:image/svg+xml,%3Csvg/%3E&lt;'} /></div>,
  path: () => <div><a href="/ok">x</a></div>,
  query: () => <div><a href="/ok?a=1&amp;b=javascript:">x</a></div>,
  absolute: () => <div><a href="https://a.test/x">x</a></div>,
  handler: () => <div><button onclick="void 0">x</button></div>,
  upperHandler: () => <div><button ONCLICK={'void 0'}>x</button></div>,
  bareHandler: () => <div><button onclick>x</button></div>,
  numericHandler: () => <div><button onclick={5}>x</button></div>,
}

/** The `href`, `src` or `onclick` the element ends up with. */
export const LITERALS_WRITTEN = {
  script: null,
  expression: null,
  legacy: null,
  template: null,
  entity: null,
  document: null,
  picture: 'data:image/png;base64,AAAA',
  drawing: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>',
  drawingExpression: 'data:image/svg+xml,%3Csvg/%3E&lt;',
  path: '/ok',
  query: '/ok?a=1&b=javascript:',
  absolute: 'https://a.test/x',
  handler: null,
  upperHandler: null,
  bareHandler: null,
  numericHandler: null,
}
