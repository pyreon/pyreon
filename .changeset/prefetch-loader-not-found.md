---
'@pyreon/router': patch
---

A prefetch of another path no longer changes the page on screen. Hovering a link whose loader throws `notFound()` used to turn the page on screen into the not-found page, and a sibling page's prefetch (`/items/2` from `/items/1`) replaced the stored loader data of the page on screen. `prefetchLoaderData` and `preloadRoute` now write the not-found state only for the path on screen. They no longer replace the data of a record on screen with another path's data. That result stays in the loader cache, and navigating there uses it. A record not on screen is still stored (#5261).
