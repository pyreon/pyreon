---
'@pyreon/styler': minor
'@pyreon/elements': patch
---

`styled()` passes on every HTML attribute that the plain element takes: `popovertarget`, `inert`, `tabindex`, `autocomplete`, the sanitized `innerHTML` and every event handler. `Element` does the same, except for the names that are its own props, such as `label` and `content`. Before, attributes that were missing from a fixed list were dropped.

- A prop with a name like `color`, `data`, `kind`, `label` or `content` reaches the DOM only on the elements that have that attribute. On any other element it is a styling prop.
- `filterProps(props, tag)` and `buildProps(props, class, tag)` take the tag. Without it, attributes that only some elements have are dropped, `label` and `content` among them.
- `innerHTML` on a styled element now behaves as on a plain element: sanitized in the browser, and an error in server rendering. Before, it was dropped in both.
- `innerHTML` on an `Element` becomes the content of the element itself, also on `button`, `fieldset` and `legend`.
