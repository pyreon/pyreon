---
'@pyreon/runtime-dom': patch
'@pyreon/vite-plugin': patch
'@pyreon/code': patch
---

A page that uses the `innerHTML` prop shows up in a production build in every browser. In a browser without a sanitizer of its own (`Element.prototype.setHTML`; measured: WebKit 27.2, the engine of Safari) the built page stayed empty, with "The sanitized `innerHTML` prop needs a sanitizer" in the console, while the dev server showed it. Chromium 159 and Firefox 159 clean the value themselves and were not affected.

The import of the sanitizer no longer depends on the text around the prop. An apostrophe, a backtick or a URL in JSX text, as in `<main><h1>Don't</h1><p innerHTML={html()} /></main>`, hid the prop from the plugin, in dev too, and so did a shorthand, quoted or computed key such as `{...{ innerHTML }}`.

`import '@pyreon/code/languages-all'` registers its 14 languages in a production build. In 0.59.1 a build registered none of them, so the editor showed those languages without colours.

Nothing has to change in an app. An app with `innerHTML` grows by the sanitizer, about 0.7 kB gzipped; other apps stay the same.
