/** Development: the routes that were reported. */
const reported = /* @__PURE__ */ new Set<string>()

/**
 * Apply a `titleTemplate` to a page title — the one funnel the SSR serializer
 * (`serialize.ts`) and the client sync (`dom.ts`) share, so the server and the
 * client cannot disagree on the result.
 *
 * The title is inserted through a FUNCTION replacer. As a replacement STRING,
 * `String.prototype.replace` expands `$&`, `` $` ``, `$'` and `$$` in it, so a
 * user-supplied title such as a product name `Sale $' today` pulled the
 * template's text after `%s` into the title instead of printing the dollar
 * sign.
 *
 * `route`: in development, the path of the route whose `meta.title` it is.
 */
export function applyTitleTemplate(
  title: string,
  template: string | ((title: string) => string) | undefined,
  route?: string,
): string {
  if (!template) return title
  if (typeof template === 'function') return template(title)
  if (process.env.NODE_ENV !== 'production' && route !== undefined && !reported.has(route)) {
    const fixed = template.replaceAll('%s', '').trim()
    if (fixed && title.includes(fixed)) {
      reported.add(route)
      console.warn(
        `[Pyreon] The titleTemplate "${template}" goes around the title of the route "${route}", and its meta.title "${title}" has "${fixed}" already. Write only the name of the page in meta.title.`,
      )
    }
  }

  return template.replace(/%s/g, () => title)
}
