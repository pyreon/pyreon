/**
 * Server HTML for `tpl-mathml-root.browser.test.tsx` (#5279). `renderToString`
 * cannot run in the page, so these are literals; `tpl-mathml-root.test.tsx`
 * renders the compiled fixture for real and asserts it equals them.
 */

/** `renderToString(<Formula />)`. */
export const FORMULA_SSR =
  '<math><mrow><mi data-testid="mi">y</mi><mrow data-testid="sum"><mi>x</mi><mo>+</mo><mn>1</mn></mrow></mrow></math>'

/** `renderToString(<Guarded />)`: the ErrorBoundary rendered its fallback. */
export const GUARDED_SSR =
  '<math><mrow><!--$--><!--pyreon-eb:Error:boom--><mi data-testid="mi">y</mi><!--/$--></mrow></math>'
