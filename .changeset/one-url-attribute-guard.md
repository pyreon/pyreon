---
'@pyreon/core': patch
'@pyreon/runtime-dom': patch
'@pyreon/runtime-server': patch
'@pyreon/head': patch
'@pyreon/compiler': patch
'@pyreon/primitives': patch
'@pyreon/react-compat': patch
---

The URL guard decides on the string that is written. Every place that writes a URL attribute (`href`, `src`, `action`, `formaction`, `data`, `poster`, `cite`, `xlink:href`) now converts the value to a string once, decides on that string and writes that string: `h()` and compiled templates in the browser, both server renderers, `@pyreon/head`, react-compat's resource hints, and `<WebView>` when its `reloadKey` changes. A refused URL behaves as before: the server leaves the attribute out, and in the browser the last allowed value stays. In `@pyreon/head` a refused URL is now removed from an existing tag, as a fresh render writes it.

A URL constant in JSX is checked by the same guard in the browser as on the server, instead of being part of the template's markup, and a compile-time `vbscript:` URL is treated like `javascript:`.

Event-handler attribute names are recognised in any case, so `ONLOAD` is treated like `onload`, and a constant such as `onclick="…"` in JSX is left out in the browser as it is on the server (use `onClick`). A name that is not a handler, such as `once`, is still an ordinary attribute.

`outerHTML` and `outerText` are not props: they replace the element itself, so no renderer writes them, from JSX or from a spread. In development the browser logs a warning that names the props for content.

A sanitizer registered with `setSanitizer()` is used by the `innerHTML` prop in every browser, including those with `el.setHTML()`.
