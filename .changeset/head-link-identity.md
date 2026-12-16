---
'@pyreon/head': patch
---

Two `<link>` entries are one tag only when `rel`, `href` and every set `hreflang`, `type`, `media` and `sizes` are equal. The `en-US` alternate is no longer lost when `x-default` points at the same URL, and RSS and Atom feeds on one href, or an icon in two sizes or for two `media` conditions, are all kept. `canonical` is one per page: a page's canonical replaces its layout's whatever the href (before, both were written). A `<meta>` without `name` or `property` is keyed by its `http-equiv` or `itemprop` instead of its position, so a layout's `charset` and a page's first `http-equiv` are no longer one tag. An explicit `key` still wins.
