/** The parts of CSS that are read as one, whatever they hold: strings, comments, `url(…)` and escapes. Else a `<` that opens a tag. */
const PARTS =
  /"[^"\\\n]*(?:\\[^][^"\\\n]*)*"?|'[^'\\\n]*(?:\\[^][^'\\\n]*)*'?|\/\*[^*]*(?:\*(?!\/)[^*]*)*(?:\*\/)?|url\([^"')\\]*(?:\\[^][^"')\\]*)*|\\[^]|<(?=[a-z/])/gi

/**
 * `css` as the content of a `<style>`: the same rules, without a `<` that opens a tag.
 * So a value can end neither the element nor one it is written into. In a string, a
 * comment and a `url(…)` the `<` is escaped; anywhere else, as in `@media (400px<width)`,
 * an escape would make it part of a name, and a space behind it changes nothing.
 */
export function styleText(css: string): string {
  if (!css.includes('<')) return css

  return css.replace(PARTS, (part) =>
    part === '<' ? '< ' : part.replace(/\\[^]|<(?=[a-z/])/gi, (sign) => (sign === '<' || sign === '\\<' ? '\\3c ' : sign)),
  )
}
