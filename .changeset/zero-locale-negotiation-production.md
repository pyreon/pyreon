---
'@pyreon/zero': minor
'@pyreon/cli': patch
'@pyreon/runtime-server': patch
'@pyreon/zero-content': patch
'@pyreon/i18n': patch
---

The production server negotiates the visitor's locale like `zero dev` does (#5086).

`zero({ i18n })` now drives request-time locale negotiation through the shared request pipeline that `createServer` and the dev server both run: a GET/HEAD of the site root (`/`, base-aware) is redirected (302, query kept) to `/<locale>/` when the locale cookie (`cookieName`, it wins) or `Accept-Language` picks a locale that is not served at the root. Before, only `vite dev` did this (through `i18nRouting()`'s dev-server middleware), so production served every visitor the default-locale page. Behaviour change: apps with `zero({ i18n })` and `detectLocale` left at its default now redirect in production (and in dev without `i18nRouting()`); set `detectLocale: false` to keep the old production behaviour.

- No redirect for anything but a document request for the root (deep links, assets, `/_pyreon/*` even when its target page is `/`, API routes, form posts); a prefetch of the root is redirected like the navigation it stands for; under `prefix-except-default` the default locale stays at `/`, so it cannot loop; crawlers without `Accept-Language` get the default locale.
- No shared cache can pin one visitor's locale: the redirect is `Cache-Control: private, no-store` with `Vary: Accept-Language, Cookie`, and the root page served without a redirect leaves with no shared-cache permission (`x-pyreon-per-visitor: locale`) and the same `Vary`. The in-process ISR cache sits after the negotiation, so it still caches the root for the visitors who stay there and never answers one who must be redirected.
- Static deploys have no server to negotiate; `/` serves the default locale (documented; no host redirect rules are emitted because none can express cookie-over-header).
- `i18nRouting()` is deprecated and does nothing but warn once; its per-request `AsyncLocalStorage` locale store is removed (`useLocale()` reads the URL prefix, in dev as in production). Removed with it: the `LocaleStore` type export of `@pyreon/zero` (and `@pyreon/zero/i18n-routing`) and `_setLocaleStoreReader` from `@pyreon/zero/internal`; the `@pyreon/cli` codemod `internal-exports-subpath` no longer rewrites imports to that name.
- `aiPlugin()` emits `/.well-known/openapi.yaml` at build (dev served it, production 404'd); dev and build now publish one list of files.
- Every zero plugin with a dev-server hook declares its production counterpart, and a test fails any that does not.

`@pyreon/runtime-server`: `_privateHeaders(headers, reason)` takes the `x-pyreon-per-visitor` value (`'locals'` by default, `'locale'` for the negotiated root). `@pyreon/zero-content`: its plugin declares its dev hook's build counterpart. `@pyreon/i18n`: docs point at `zero({ i18n })` instead of `i18nRouting`.

Upgrade: manual — remove `i18nRouting(...)` from `vite.config` and move its `detectLocale` / `cookieName` / `strategy` into `zero({ i18n })`; set `detectLocale: false` if production must keep serving `/` to every visitor without a redirect; drop any import of the `LocaleStore` type or `_setLocaleStoreReader`.
