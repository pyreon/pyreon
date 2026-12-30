---
"@pyreon/router": minor
"@pyreon/zero": minor
---

An address without a page shows the not-found page of the nearest layout also when the path of that layout has a parameter. With `routes/[lang]/_404.tsx`, or a `notFoundComponent` on the route `/:lang`, `/de/unknown` had no page at all, or that of the root. Now it has the page of the language: `useParams()` has `lang: 'de'` in its layouts, and their guards, loaders and `meta` count as for any page.

The address goes down the routes as for a page, a written part before a parameter. So nothing below `/shop` gets the page of `[lang]`.

Upgrade: none, unless your app has such a not-found page. Then an address with one unknown part, such as `/unknown`, shows it too, with that part as the parameter. Where only known values make sense, throw `notFound()` in the loader of the layout, or check the value in its not-found page.
