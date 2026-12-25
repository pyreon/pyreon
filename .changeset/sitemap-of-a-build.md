---
'@pyreon/zero': patch
---

The `sitemap.xml` of a build names each page at its own address, in every language.

- With `zero({ i18n })` it lists the pages of all languages, also without `useSsgPaths`, and `hreflang: true` links them. It used to list the paths without a language only: with the strategy `'prefix'` no page has such an address.
- The page of `posts/index.tsx` is `/posts`, as in the links of the app. It used to be `/posts/`, which has no file with `ssg.format: 'file'`. For a host that redirects `/posts` to `/posts/`, `trailingSlash: 'always'` writes every address with the slash.
- When there is no `src/routes` below the `root` of Vite, the build says that it wrote no `sitemap.xml`, or that it has only the `additionalPaths`. It used to say nothing.
- With `useSsgPaths` it is written before the adapter takes the output, wherever `seoPlugin()` stands among the plugins. It used to come after that: `vercelAdapter()` deployed no `sitemap.xml`, and in the output for Cloudflare it was not in the list of files.
- `cloudflareAdapter()` keeps `_routes.json` within the 100 rules that Cloudflare accepts, also when the build has more than 98 prerendered pages, and says how many pages and files have no rule. The worker answers those: a file from the assets, a page by rendering it again, which a page whose loader reads files of the project can't do there.
