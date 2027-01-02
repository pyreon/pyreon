---
"@pyreon/a11y": minor
"@pyreon/compiler": patch
"@pyreon/core": minor
"@pyreon/head": minor
"@pyreon/router": minor
"@pyreon/zero": minor
---

**The `meta.title` of a route is a title like any other in `@pyreon/head`.** It counts as if the component of the route said `useHead({ title })` first. So a layout's `useHead()` counts less, the page's own counts more, and a `titleTemplate` applies to it. The order is the same in the HTML of the server, on the first page and after a click.

With tabs, only the tab that shows gives the title.

A `titleTemplate` that is a function follows the signals it reads in every layout, also when the visitor comes back to it.

A production build of `@pyreon/zero` whose routes have no `meta.title` leaves this out (`globalThis.__PYREON_ROUTER_TITLES__`).

A first page that was refused, or failed to load, is announced to a screen reader when it shows after that, also at the same address.

Upgrade: manual — `titleTemplate` now applies to `meta.title`. Where `meta.title` holds the whole title already, such as "Pricing | Acme" beside `titleTemplate: '%s | Acme'`, write only the part of the page, "Pricing". Development says so in the console once for each such route. Where a layout sets a title made from `meta.title`, set a `titleTemplate` there instead: the title that a layout says counts less than the `meta.title` of the page, now on the first page too.
