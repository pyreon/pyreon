// ─── HTML escape — shared helper ───────────────────────────────────────────
//
// `escapeHtmlText` is for text content, where quotes need no escape. An
// attribute value goes through `emitAttribute` of `pipeline/emit-jsx.ts`,
// which writes JSX.
//
// Performance note: the chained `.replace(/&/g, ...)` shape is
// idiomatic + fast for short strings (the dominant case in markdown
// output — heading text, attribute values). A single regex with a
// lookup table is marginally faster for very long strings but the
// readability cost isn't worth it at our scale.

/**
 * Escape `&`, `<`, `>` for use as HTML text content. Suitable for
 * markdown body text and code-block content. Does NOT escape quotes,
 * so it is not for a value inside `attr="..."`.
 *
 * @internal exported for testing
 */
export function escapeHtmlText(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}
