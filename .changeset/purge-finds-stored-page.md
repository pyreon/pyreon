---
'@pyreon/zero': patch
---

`revalidateNow(page)` finds a page the way it was stored. Give the address as a visitor opens it: on a route with a `search`, `/orders?page=1` and `/orders?utm_source=x` drop the page they are answered with. Pages of the path with another query stay. The path may be written in any usual way: `/news/`, `//news` and `/%6eews` drop the page `/news`.

With a `cacheKey` function, `revalidateNow` takes a key that function returns and drops every page under it, also those with a query, and those that another server or an earlier run put into the same store. A key with a line break is not used: its page is rendered for every request, and the console says why. The same goes for a `cacheKey` that returns no string.

The answer has a `problem` when a stored page cannot be dropped, for example because the store has no `delete`, when nothing can be stored under what you gave, or when you gave an address and the page of that address is stored under a key of your `cacheKey`. `revalidateTag` says so too.
