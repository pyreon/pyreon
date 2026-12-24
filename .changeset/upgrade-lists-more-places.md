---
'@pyreon/cli': patch
---

`pyreon upgrade` to 0.60 lists more of what it cannot change, with file and line: `createLink`, `prefetchRoute`, `LinkRenderProps` and `<zero.Link href>`; a `createISRHandler` it cannot take apart; `i18nRouting` outside the plugins array; and `setLocale` taken out of `@pyreon/zero` by destructuring. Notes say what changed in the options of `revalidateHandler`, and which links are not followed.

`url-state-own-router` keeps the statement after a removed `setUrlRouter(router)` where it was: `if (dev) log(); else setUrlRouter(router)` keeps an empty `else {}`.
