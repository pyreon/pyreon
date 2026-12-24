---
"@pyreon/zero": patch
---

Any text may be on the OG card of a route. Characters that SVG does not have are left out, there and in the texts of OG templates, feeds and sitemaps. A text of more than 500 characters is cut, all texts of a card together are at most 2,000 characters long, and a card has at most 30 emoji.

The endpoint for the cards of a running server answers 503 with `Retry-After` when 100 requests wait already, or when one has waited for ten seconds.
