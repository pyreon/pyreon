---
'@pyreon/zero': patch
---

`seoMiddleware` answers in development, and knows the base of the app (#5576).

- In development the middleware of an app is asked for a path with an extension, such as `/sitemap.xml` or `/feed.json`, when there is no such file. These requests used to get the HTML template.
- With `base: '/app/'` the sitemap and the feed are at `/app/sitemap.xml` and `/app/rss.xml`, and their addresses have the base. `/robots.txt` stays at the root of the site.
- `seoMiddleware` makes the sitemap from the routes of the app. It used to read `src/routes` below the working directory, so a deployed server without the sources answered `/sitemap.xml` with an HTML page.
- With `zero({ i18n })` that sitemap lists the pages of every language, and `hreflang: true` links the languages of a page.
- `sitemap.exclude` leaves a page out in every language, there and in the `sitemap.xml` of a build: `'/admin'` finds `/de/admin` too, and `'/de/admin'` only the German page. Before, a build with `useSsgPaths` listed `/de/admin`. A page without a language prefix can no longer be left out on its own.
- API routes (`src/routes/api/posts.ts`) are no longer listed as pages, neither there nor in the `sitemap.xml` of a build.
- On Vercel and Cloudflare the server is asked for `/robots.txt`, `/sitemap.xml`, `/favicon.*` and `/site.webmanifest` when the build has no such file, so `seoMiddleware` or an API route can answer them. The host used to answer 404 by itself. An app without a favicon file is asked for `/favicon.ico` too, as on Node.
