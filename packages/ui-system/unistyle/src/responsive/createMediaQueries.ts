type Css = (strings: TemplateStringsArray, ...values: any[]) => any

export type CreateMediaQueries = <
  B extends Record<string, number>,
  R extends number,
  C extends Css,
>(props: {
  breakpoints: B
  /** The font size of the page in px. Default 16. */
  rootSize?: R | undefined
  css: C
}) => Record<keyof B, (...args: any[]) => string>

// Implementation uses Record<string, ...> which is widened from Record<keyof B, ...>;
// the generic constraint on CreateMediaQueries ensures callers get the narrower type.
const createMediaQueries: CreateMediaQueries = ((props: {
  breakpoints: Record<string, number>
  rootSize?: number | undefined
  css: Css
}) => {
  const { breakpoints, rootSize = 16, css } = props

  // Direct for-in + mutation. The prior `Object.keys.reduce` allocated the
  // keys array and paid reduce-callback overhead per iteration. Hot at
  // PyreonUI mount and on any theme/rootSize change. Ported from
  // vitus-labs `e573e6c4`; measured upstream: +15.9%.
  const acc: Record<string, (...args: [TemplateStringsArray, ...any[]]) => string> = {}
  for (const key in breakpoints) {
    const breakpointValue = breakpoints[key]
    if (breakpointValue === 0) {
      acc[key] = (...args: [TemplateStringsArray, ...any[]]) => css(...args)
    } else {
      // The inner `if (breakpointValue != null)` has no `else` — a
      // null/undefined breakpoint value is impossible (the type system
      // constrains values to numbers), so the implicit-else "skip" branch is a
      // defensive guard the normal flow never reaches.
      /* v8 ignore else */
      if (breakpointValue != null) {
        const emSize = breakpointValue / rootSize
        acc[key] = (...args: [TemplateStringsArray, ...any[]]) => css`
          @media only screen and (min-width: ${emSize}em) {
            ${css(...args)};
          }
        `
      }
    }
  }

  return acc
}) as CreateMediaQueries

export default createMediaQueries
