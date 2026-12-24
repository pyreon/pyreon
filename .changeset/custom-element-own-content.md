---
'@pyreon/compiler': patch
'@pyreon/runtime-dom': patch
---

A custom element that adds content to itself when an attribute is set keeps it. That holds for an attribute by name with a value from your code, `<x-el state={props.state}>{text}</x-el>`, and for a spread of anything but a plain name, `<x-el {...props.rest}>{text}</x-el>` or `<x-el {...getProps()}>{text}</x-el>`. Those attributes are written once the element's content is in place, so a text does not overwrite the addition, and hydration does not take it for content of the server. The value is still worked out before the content, as on the server, so `id={createUniqueId()}` gives the same id. Listeners are still set first.

Not changed: the spread of a plain name, `<x-el {...rest}>`, and an attribute with a fixed text, `<x-el state="open">`, are applied before the content.

Also not changed: an attribute by name on an element that has a component next to a text or a value, or in front of another element, `<x-el state={props.state}>{text}<Icon /></x-el>`. With a component alone, or behind elements only, the addition is kept, unless `templatizeComponentChildren: false` is set in `@pyreon/vite-plugin`.

On a fresh mount every spread is applied before the content, so there the addition stands in front of it. Content that the element added before the page is hydrated is replaced when the element has a spread and a value as its content, `<x-el {...props.rest}>{text}</x-el>`, or nothing inside.

An element with a spread that stands on the page twice stays live when one of the two goes.

Compiled code calls a new runtime helper, `_afterContent` from `@pyreon/runtime-dom`. Update the `@pyreon/*` packages together.
