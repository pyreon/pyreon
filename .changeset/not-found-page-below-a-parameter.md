---
"@pyreon/router": minor
"@pyreon/zero": minor
---

An address without a page shows the not-found page of the nearest layout also when the path of that layout has a parameter. With `routes/[lang]/_404.tsx`, or a `notFoundComponent` on the route `/:lang`, `/de/unknown` had no page at all, or that of the root. Now it has the page of the language: `useParams()` has `lang: 'de'` in its layouts, and their guards, loaders and `meta` count as for any page.

The address goes down the routes as for a page, a written part before a parameter. So nothing below `/shop` gets the page of `[lang]`. A route written by hand has its not-found page below each `alias`, too.

Upgrade: manual — only for an app with such a not-found page. There an address that begins with an unknown part, such as `/unknown/page`, shows it too, with that part as the parameter. To show the page of the site for values you do not know, throw `notFound()` in the guard of the layout: a guard gets the not-found page above it.
