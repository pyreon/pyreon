---
'@pyreon/compiler': patch
'@pyreon/core': patch
'@pyreon/runtime-dom': patch
'@pyreon/runtime-server': patch
---

An attribute is written the same way by compiled templates, by `h()` and on the server, for every attribute of the HTML and SVG standards.

- **`true` and `false` are words on the attributes that take them**: `aria-*`, `draggable`, `spellcheck`, `contenteditable`, `writingsuggestions` and SVG's `preserveAlpha`. `<span aria-hidden>` writes `aria-hidden="true"`, `<button aria-expanded={false}>` writes `aria-expanded="false"`, `<img draggable={false}>` writes `draggable="false"`. On every other attribute a boolean still means present or missing (#5441, #5443).
- **A text is written as given.** `translate="no"`, `autocorrect="off"`, `draggable="false"` and `<img width="100%">` reach the page unchanged through `h()` and in an element with a spread. An empty text makes a boolean attribute present: `disabled=""` disables, `muted=""` mutes (#5440).
- **`value` in templates.** `undefined` or `null` as the `value` of `<progress>`, `<meter>`, `<li>`, `<option>`, `<button>` or `<data>` is no value. Before, `<progress value={undefined}>` threw, and `<option>` got the text "undefined". A boolean `value` is the text "true" or "false" everywhere, which it was in templates only.
- **`checked` and `selected` are the live state, and their first value is the default** that `form.reset()` returns to, in templates and through `h()`. A signal moves `selected` also after the user has changed the `<select>`.
- **Custom elements** follow the same rules for the attributes that every element has. `<my-card translate="no">` turned translation on, `title={undefined}` wrote the text "undefined", and `hidden=""` did not hide. A property that the element's class defines itself still gets the value as it is.
- **Names.** The server writes `accesskey`, `closedby`, `commandfor`, the `shadowroot…` attributes, `srcdoc` and SVG's `refX`, `refY`, `primitiveUnits` and `preserveAlpha` under the name of the standard, also when JSX spells them in camelCase. ARIA's property names work everywhere: `ariaExpanded` is `aria-expanded`. `acceptCharset`, `httpEquiv` and `htmlFor` are removed again when their value becomes `undefined`. `className` takes arrays and objects on the server too, as `class` does.
- `popover` accepts a boolean in JSX: `<div popover>`.

`filterRes`, which SVG 2 removed, gets no special treatment on the server any more.
