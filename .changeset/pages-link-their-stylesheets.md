---
"@pyreon/server": minor
"@pyreon/zero": minor
"@pyreon/router": patch
"@pyreon/styler": patch
---

The HTML of a page links every stylesheet that its layouts and its route import, with what they import, and no other page's. A page is styled from the first paint and without JavaScript: prerendered, server-rendered (string, streaming), from the ISR cache, and also an error page or the not-found page. Pages that `codeSplitting.groups` puts into one file link its stylesheet. In 0.61 a page links the stylesheet of the client entry; the stylesheets that its route imports come with the route's script.

The order is the one in which the browser added the files until now, on a first load and after a click in the app alike: the client entry, the layouts, the page, and what a file imports before its own rules. So the same rule wins as before. The app finds the links when it starts and asks for no stylesheet twice. What `@pyreon/styler` adds in the browser goes in front of them; on a page without rules of its own a `<meta name="pyreon-styler">` marks that place, so the page has no inline style and a policy with `style-src 'self'` refuses nothing. `ssg: { earlyHints: true }` names the stylesheets of a page as well.

An app whose every page is islands-only has the images, the fonts and the stylesheets that its pages use in the build output. The service worker of `zero({ pwa })` keeps them when the browser visits the page, and the stylesheets of a prerendered page from the start, with the page.

For your own server, `createHandler` and `renderPage` of `@pyreon/server` take `clientStyles`: the stylesheets of the built client, by the `hmrId` of a route. `renderPage` names those of the page in `result.stylesheets`, and `processTemplate` puts the link tags in `styles` at the end of the head.

Upgrade: none
