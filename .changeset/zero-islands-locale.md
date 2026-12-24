---
'@pyreon/zero': patch
---

With `zero({ i18n })`, the islands of an islands-only page (`export const hydrate = 'islands'`) now read the locale of the URL. No router and no routes module run on such a page, so `useLocale()` returned `'en'` there whatever the URL, and formatters used the browser's language over the server's HTML. zero wraps every island in the routed locale; your own `islandRoot` runs inside it and can read it. The router is still not loaded.
