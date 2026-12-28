/**
 * Where an `<input>` keeps the `checked` its app wrote last. The browser changes
 * the live property with every click, so this is the only place that says what
 * the app wants: `runtime-dom` writes it, a compat layer with controlled boxes
 * reads it.
 */
export const WRITTEN_CHECKED: unique symbol = Symbol('pyreon.checked')
